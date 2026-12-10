
const express = require("express");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

function requireAdmin(req, res, next) {
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({
      message: "Admin access required"
    });
  }

  next();
}

// Dashboard statistics
router.get("/dashboard", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const [[users]] = await db.query(
      "SELECT COUNT(*) AS total FROM users"
    );

    const [[businesses]] = await db.query(
      `SELECT
        COUNT(*) AS total,
        SUM(verification_status = 'PENDING') AS pending,
        SUM(verification_status = 'APPROVED') AS approved
       FROM businesses`
    );

    const [[deals]] = await db.query(
      `SELECT
        COUNT(*) AS total,
        SUM(status = 'PENDING') AS pending
       FROM deals`
    );

    const [[coupons]] = await db.query(
      "SELECT COUNT(*) AS total FROM coupons"
    );

    res.json({
      users: users.total,
      businesses: businesses.total,
      pendingBusinesses: businesses.pending || 0,
      approvedBusinesses: businesses.approved || 0,
      deals: deals.total,
      pendingDeals: deals.pending || 0,
      coupons: coupons.total
    });
  } catch (error) {
    console.error("Admin dashboard error:", error);
    res.status(500).json({
      message: "Unable to load admin dashboard"
    });
  }
});

// List pending businesses
router.get("/businesses/pending", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT b.*, u.full_name AS owner_name,
      u.email AS owner_email, c.name AS category_name
      FROM businesses b
      JOIN users u ON b.owner_id = u.id
      LEFT JOIN categories c ON b.category_id = c.id
      WHERE b.verification_status = 'PENDING'
      ORDER BY b.created_at DESC
    `);

    res.json({ businesses: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Unable to retrieve pending businesses"
    });
  }
});

// Approve, reject or suspend a business.
// A first-time approval starts a 14-day Growth trial.
router.patch("/businesses/:id/status", authenticateToken, requireAdmin, async (req, res) => {
  let connection;

  try {
    const businessId = Number(req.params.id);
    const { status } = req.body;

    const allowed = ["APPROVED", "REJECTED", "SUSPENDED"];

    if (!Number.isInteger(businessId) || businessId <= 0) {
      return res.status(400).json({
        message: "Invalid business ID"
      });
    }

    if (!allowed.includes(status)) {
      return res.status(400).json({
        message: "Invalid business status"
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [result] = await connection.query(
      "UPDATE businesses SET verification_status = ? WHERE id = ?",
      [status, businessId]
    );

    if (result.affectedRows === 0) {
      await connection.rollback();

      return res.status(404).json({
        message: "Business not found"
      });
    }

    let trialStarted = false;

    if (status === "APPROVED") {
      const [[growthPlan]] = await connection.query(
        `SELECT id
         FROM subscription_plans
         WHERE plan_code = 'GROWTH'
           AND is_active = TRUE
         LIMIT 1`
      );

      if (!growthPlan) {
        throw new Error("Active Growth subscription plan not found");
      }

      const [subscriptionResult] = await connection.query(
        `INSERT IGNORE INTO business_subscriptions
         (business_id, plan_id, status, trial_started_at, trial_ends_at)
         VALUES (?, ?, 'TRIALING', NOW(), DATE_ADD(NOW(), INTERVAL 14 DAY))`,
        [businessId, growthPlan.id]
      );

      trialStarted = subscriptionResult.affectedRows === 1;
    }

    await connection.commit();

    res.json({
      message: `Business ${status.toLowerCase()} successfully`,
      businessId,
      status,
      trialStarted
    });

  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Business status update error:", error);

    res.status(500).json({
      message: "Unable to update business status"
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

// List pending deals
router.get("/deals/pending", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT d.*, b.name AS business_name,
      b.city, u.full_name AS owner_name
      FROM deals d
      JOIN businesses b ON d.business_id = b.id
      JOIN users u ON b.owner_id = u.id
      WHERE d.status = 'PENDING'
      ORDER BY d.created_at DESC
    `);

    res.json({ deals: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Unable to retrieve pending deals"
    });
  }
});

// Approve, reject or pause a deal
router.patch("/deals/:id/status", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ["ACTIVE", "REJECTED", "PAUSED"];

    if (!allowed.includes(status)) {
      return res.status(400).json({
        message: "Invalid deal status"
      });
    }

    const [result] = await db.query(
      "UPDATE deals SET status = ? WHERE id = ?",
      [status, req.params.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: "Deal not found"
      });
    }

    res.json({
      message: `Deal ${status.toLowerCase()} successfully`,
      dealId: Number(req.params.id),
      status
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Unable to update deal status"
    });
  }
});

module.exports = router;
