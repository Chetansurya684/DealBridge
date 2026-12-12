
const express = require("express");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

// ==========================================
// ADMIN AUTHORIZATION
// ==========================================

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "ADMIN") {
    return res.status(403).json({
      message: "Admin access required"
    });
  }

  next();
}

router.use(authenticateToken, requireAdmin);

// ==========================================
// PAGINATION HELPERS
// ==========================================

function getListOptions(req) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, parseInt(req.query.limit, 10) || 10)
  );

  return {
    page,
    limit,
    offset: (page - 1) * limit,
    search: String(req.query.search || "").trim()
  };
}

function sendList(res, rows, total, options, key) {
  res.json({
    [key]: rows,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages: Math.ceil(total / options.limit)
    }
  });
}

// ==========================================
// DASHBOARD STATISTICS
// ==========================================

router.get("/dashboard", async (req, res) => {
  try {
    const [[users]] = await db.query(
      "SELECT COUNT(*) AS total FROM users"
    );

    const [[businesses]] = await db.query(`
      SELECT
        COUNT(*) AS total,
        SUM(verification_status = 'PENDING') AS pending,
        SUM(verification_status = 'APPROVED') AS approved
      FROM businesses
    `);

    const [[deals]] = await db.query(`
      SELECT
        COUNT(*) AS total,
        SUM(status = 'PENDING') AS pending
      FROM deals
    `);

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

// ==========================================
// ALL USERS
// ==========================================

router.get("/users", async (req, res) => {
  try {
    const options = getListOptions(req);
    const search = `%${options.search}%`;

    const [[count]] = await db.query(`
      SELECT COUNT(*) AS total
      FROM users
      WHERE (
        full_name LIKE ?
        OR email LIKE ?
        OR phone LIKE ?
        OR role LIKE ?
      )
    `, [search, search, search, search]);

    const [rows] = await db.query(`
      SELECT
        id,
        full_name,
        email,
        phone,
        role,
        created_at,
        email_verified_at,
        phone_verified_at
      FROM users
      WHERE (
        full_name LIKE ?
        OR email LIKE ?
        OR phone LIKE ?
        OR role LIKE ?
      )
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `, [
      search,
      search,
      search,
      search,
      options.limit,
      options.offset
    ]);

    sendList(res, rows, count.total, options, "users");
  } catch (error) {
    console.error("Admin users error:", error);

    res.status(500).json({
      message: "Unable to retrieve users"
    });
  }
});

// ==========================================
// ALL BUSINESSES
// ==========================================

router.get("/businesses", async (req, res) => {
  try {
    const options = getListOptions(req);
    const search = `%${options.search}%`;

    const where = `
      WHERE (
        b.name LIKE ?
        OR b.city LIKE ?
        OR b.phone LIKE ?
        OR b.verification_status LIKE ?
        OR u.full_name LIKE ?
        OR u.email LIKE ?
      )
    `;

    const params = [
      search, search, search, search, search, search
    ];

    const [[count]] = await db.query(`
      SELECT COUNT(*) AS total
      FROM businesses b
      JOIN users u ON b.owner_id = u.id
      ${where}
    `, params);

    const [rows] = await db.query(`
      SELECT
        b.id,
        b.name,
        b.description,
        b.phone,
        b.email,
        b.address,
        b.city,
        b.state,
        b.postal_code,
        b.latitude,
        b.longitude,
        b.verification_status,
        b.image_url,
        b.created_at,
        u.id AS owner_id,
        u.full_name AS owner_name,
        u.email AS owner_email,
        c.name AS category_name
      FROM businesses b
      JOIN users u ON b.owner_id = u.id
      LEFT JOIN categories c ON b.category_id = c.id
      ${where}
      ORDER BY b.created_at DESC
      LIMIT ? OFFSET ?
    `, [...params, options.limit, options.offset]);

    sendList(res, rows, count.total, options, "businesses");
  } catch (error) {
    console.error("Admin businesses error:", error);

    res.status(500).json({
      message: "Unable to retrieve businesses"
    });
  }
});

// ==========================================
// ALL DEALS
// ==========================================

router.get("/deals", async (req, res) => {
  try {
    const options = getListOptions(req);
    const search = `%${options.search}%`;

    const where = `
      WHERE (
        d.title LIKE ?
        OR d.status LIKE ?
        OR d.discount_type LIKE ?
        OR b.name LIKE ?
        OR b.city LIKE ?
        OR u.full_name LIKE ?
      )
    `;

    const params = [
      search, search, search, search, search, search
    ];

    const [[count]] = await db.query(`
      SELECT COUNT(*) AS total
      FROM deals d
      JOIN businesses b ON d.business_id = b.id
      JOIN users u ON b.owner_id = u.id
      ${where}
    `, params);

    const [rows] = await db.query(`
      SELECT
        d.id,
        d.business_id,
        d.title,
        d.description,
        d.discount_type,
        d.discount_value,
        d.terms,
        d.starts_at,
        d.expires_at,
        d.total_claim_limit,
        d.status,
        d.created_at,
        b.name AS business_name,
        b.city,
        b.phone AS business_phone,
        u.full_name AS owner_name,
        u.email AS owner_email
      FROM deals d
      JOIN businesses b ON d.business_id = b.id
      JOIN users u ON b.owner_id = u.id
      ${where}
      ORDER BY d.created_at DESC
      LIMIT ? OFFSET ?
    `, [...params, options.limit, options.offset]);

    sendList(res, rows, count.total, options, "deals");
  } catch (error) {
    console.error("Admin deals error:", error);

    res.status(500).json({
      message: "Unable to retrieve deals"
    });
  }
});

// ==========================================
// ALL COUPONS
// ==========================================

router.get("/coupons", async (req, res) => {
  try {
    const options = getListOptions(req);
    const search = `%${options.search}%`;

    const where = `
      WHERE (
        c.coupon_code LIKE ?
        OR c.status LIKE ?
        OR u.full_name LIKE ?
        OR u.email LIKE ?
        OR d.title LIKE ?
        OR b.name LIKE ?
      )
    `;

    const params = [
      search, search, search, search, search, search
    ];

    const [[count]] = await db.query(`
      SELECT COUNT(*) AS total
      FROM coupons c
      JOIN users u ON c.customer_id = u.id
      JOIN deals d ON c.deal_id = d.id
      JOIN businesses b ON d.business_id = b.id
      ${where}
    `, params);

    const [rows] = await db.query(`
      SELECT
        c.id,
        c.coupon_code,
        c.status,
        c.claimed_at,
        c.redeemed_at,
        u.id AS customer_id,
        u.full_name AS customer_name,
        u.email AS customer_email,
        d.id AS deal_id,
        d.title AS deal_title,
        d.discount_type,
        d.discount_value,
        b.id AS business_id,
        b.name AS business_name,
        b.city AS business_city
      FROM coupons c
      JOIN users u ON c.customer_id = u.id
      JOIN deals d ON c.deal_id = d.id
      JOIN businesses b ON d.business_id = b.id
      ${where}
      ORDER BY c.claimed_at DESC
      LIMIT ? OFFSET ?
    `, [...params, options.limit, options.offset]);

    sendList(res, rows, count.total, options, "coupons");
  } catch (error) {
    console.error("Admin coupons error:", error);

    res.status(500).json({
      message: "Unable to retrieve coupons"
    });
  }
});

// ==========================================
// PENDING BUSINESS APPROVALS
// ==========================================

router.get("/businesses/pending", async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        b.*,
        u.full_name AS owner_name,
        u.email AS owner_email,
        c.name AS category_name
      FROM businesses b
      JOIN users u ON b.owner_id = u.id
      LEFT JOIN categories c ON b.category_id = c.id
      WHERE b.verification_status = 'PENDING'
      ORDER BY b.created_at DESC
    `);

    res.json({ businesses: rows });
  } catch (error) {
    console.error("Pending businesses error:", error);

    res.status(500).json({
      message: "Unable to retrieve pending businesses"
    });
  }
});

// ==========================================
// APPROVE / REJECT / SUSPEND BUSINESS
// First approval starts a 14-day Growth trial
// ==========================================

router.patch("/businesses/:id/status", async (req, res) => {
  let connection;

  try {
    const businessId = Number(req.params.id);
    const { status } = req.body;

    const allowed = [
      "APPROVED",
      "REJECTED",
      "SUSPENDED"
    ];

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
      `UPDATE businesses
       SET verification_status = ?
       WHERE id = ?`,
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
      const [[growthPlan]] = await connection.query(`
        SELECT id
        FROM subscription_plans
        WHERE plan_code = 'GROWTH'
          AND is_active = TRUE
        LIMIT 1
      `);

      if (!growthPlan) {
        throw new Error("Active Growth subscription plan not found");
      }

      const [subscriptionResult] = await connection.query(`
        INSERT IGNORE INTO business_subscriptions
        (
          business_id,
          plan_id,
          status,
          trial_started_at,
          trial_ends_at
        )
        VALUES (
          ?,
          ?,
          'TRIALING',
          NOW(),
          DATE_ADD(NOW(), INTERVAL 14 DAY)
        )
      `, [businessId, growthPlan.id]);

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

// ==========================================
// PENDING DEAL APPROVALS
// ==========================================

router.get("/deals/pending", async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        d.*,
        b.name AS business_name,
        b.city,
        u.full_name AS owner_name
      FROM deals d
      JOIN businesses b ON d.business_id = b.id
      JOIN users u ON b.owner_id = u.id
      WHERE d.status = 'PENDING'
      ORDER BY d.created_at DESC
    `);

    res.json({ deals: rows });
  } catch (error) {
    console.error("Pending deals error:", error);

    res.status(500).json({
      message: "Unable to retrieve pending deals"
    });
  }
});

// ==========================================
// APPROVE / REJECT / PAUSE DEAL
// ==========================================

router.patch("/deals/:id/status", async (req, res) => {
  try {
    const dealId = Number(req.params.id);
    const { status } = req.body;

    const allowed = [
      "ACTIVE",
      "REJECTED",
      "PAUSED"
    ];

    if (!Number.isInteger(dealId) || dealId <= 0) {
      return res.status(400).json({
        message: "Invalid deal ID"
      });
    }

    if (!allowed.includes(status)) {
      return res.status(400).json({
        message: "Invalid deal status"
      });
    }

    const [result] = await db.query(
      "UPDATE deals SET status = ? WHERE id = ?",
      [status, dealId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: "Deal not found"
      });
    }

    res.json({
      message: `Deal ${status.toLowerCase()} successfully`,
      dealId,
      status
    });
  } catch (error) {
    console.error("Deal status update error:", error);

    res.status(500).json({
      message: "Unable to update deal status"
    });
  }
});

module.exports = router;
