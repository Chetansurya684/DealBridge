
const express = require("express");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

function requireBusinessOwner(req, res, next) {
  if (req.user.role !== "BUSINESS_OWNER") {
    return res.status(403).json({
      message: "Business owner access required"
    });
  }

  next();
}

// Get all active subscription plans.
// Enterprise uses custom pricing and custom deal limits.
router.get("/plans", async (req, res) => {
  try {
    const [plans] = await db.query(`
      SELECT
        id,
        plan_code,
        plan_name,
        monthly_price,
        max_active_deals,
        priority_listing,
        advanced_analytics,

        CASE
          WHEN plan_code = 'ENTERPRISE' THEN 'CUSTOM'
          WHEN monthly_price IS NULL THEN 'CUSTOM'
          ELSE 'FIXED'
        END AS pricing_type,

        CASE
          WHEN plan_code = 'ENTERPRISE' THEN 'CUSTOM'
          WHEN max_active_deals IS NULL THEN 'CUSTOM'
          ELSE 'FIXED'
        END AS deal_limit_type

      FROM subscription_plans
      WHERE is_active = 1
      ORDER BY
        CASE plan_code
          WHEN 'BASIC' THEN 1
          WHEN 'GROWTH' THEN 2
          WHEN 'PREMIUM' THEN 3
          WHEN 'ENTERPRISE' THEN 4
          ELSE 5
        END
    `);

    res.json({ plans });
  } catch (error) {
    console.error("Subscription plans error:", error);

    res.status(500).json({
      message: "Unable to retrieve subscription plans"
    });
  }
});

// Get subscriptions belonging to the logged-in business owner.
router.get(
  "/mine",
  authenticateToken,
  requireBusinessOwner,
  async (req, res) => {
    try {
      // Expire trials and paid subscriptions when their end date passes.
      // Expired subscriptions are moved to the Basic plan.
      await db.query(`
        UPDATE business_subscriptions bs
        JOIN businesses b
          ON b.id = bs.business_id
        JOIN subscription_plans basic
          ON basic.plan_code = 'BASIC'
          AND basic.is_active = 1
        SET
          bs.plan_id = basic.id,
          bs.status = 'EXPIRED',
          bs.cancel_at_period_end = 0
        WHERE b.owner_id = ?
          AND (
            (
              bs.status = 'TRIALING'
              AND bs.trial_ends_at IS NOT NULL
              AND bs.trial_ends_at <= NOW()
            )
            OR
            (
              bs.status = 'ACTIVE'
              AND bs.current_period_end IS NOT NULL
              AND bs.current_period_end <= NOW()
            )
          )
      `, [req.user.id]);

      const [subscriptions] = await db.query(`
        SELECT
          b.id AS business_id,
          b.name AS business_name,
          b.verification_status,

          bs.id AS subscription_id,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN basic.plan_code
            ELSE sp.plan_code
          END AS plan_code,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN basic.plan_name
            ELSE sp.plan_name
          END AS plan_name,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN basic.monthly_price
            ELSE sp.monthly_price
          END AS monthly_price,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN basic.max_active_deals
            ELSE sp.max_active_deals
          END AS max_active_deals,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN basic.priority_listing
            ELSE sp.priority_listing
          END AS priority_listing,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN basic.advanced_analytics
            ELSE sp.advanced_analytics
          END AS advanced_analytics,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN 'FIXED'
            WHEN sp.plan_code = 'ENTERPRISE'
              THEN 'CUSTOM'
            WHEN sp.monthly_price IS NULL
              THEN 'CUSTOM'
            ELSE 'FIXED'
          END AS pricing_type,

          CASE
            WHEN bs.id IS NULL OR sp.id IS NULL
              THEN 'FIXED'
            WHEN sp.plan_code = 'ENTERPRISE'
              THEN 'CUSTOM'
            WHEN sp.max_active_deals IS NULL
              THEN 'CUSTOM'
            ELSE 'FIXED'
          END AS deal_limit_type,

          COALESCE(bs.status, 'NOT_ASSIGNED') AS subscription_status,
          bs.trial_started_at,
          bs.trial_ends_at,
          bs.current_period_start,
          bs.current_period_end,
          bs.cancel_at_period_end

        FROM businesses b

        LEFT JOIN business_subscriptions bs
          ON bs.business_id = b.id

        LEFT JOIN subscription_plans sp
          ON sp.id = bs.plan_id

        JOIN subscription_plans basic
          ON basic.plan_code = 'BASIC'
          AND basic.is_active = 1

        WHERE b.owner_id = ?
        ORDER BY b.id DESC
      `, [req.user.id]);

      res.json({ subscriptions });
    } catch (error) {
      console.error("My subscriptions error:", error);

      res.status(500).json({
        message: "Unable to retrieve your subscriptions"
      });
    }
  }
);

// Select a subscription plan for an owned business.
router.post(
  "/:businessId/select-plan",
  authenticateToken,
  requireBusinessOwner,
  async (req, res) => {
    let connection;

    try {
      const businessId = Number(req.params.businessId);
      const planCode = String(req.body.planCode || "")
        .trim()
        .toUpperCase();

      if (!Number.isInteger(businessId) || businessId <= 0) {
        return res.status(400).json({
          message: "Invalid business ID"
        });
      }

      if (!planCode) {
        return res.status(400).json({
          message: "Plan code is required"
        });
      }

      if (!["BASIC", "GROWTH", "PREMIUM", "ENTERPRISE"].includes(planCode)) {
        return res.status(400).json({
          message: "Invalid subscription plan"
        });
      }

      // Enterprise requires a custom agreement.
      // It must never be activated through free self-service selection.
      if (planCode === "ENTERPRISE") {
        return res.status(409).json({
          message: "Enterprise requires a custom agreement. Please contact DealBridge for pricing and activation."
        });
      }

      // Growth and Premium require verified online payment.
      if (planCode !== "BASIC") {
        return res.status(409).json({
          message: "Online subscription payments are not available yet. Paid plan activation will be enabled after payment integration."
        });
      }

      connection = await db.getConnection();
      await connection.beginTransaction();

      const [businesses] = await connection.query(
        `SELECT id
         FROM businesses
         WHERE id = ? AND owner_id = ?
         FOR UPDATE`,
        [businessId, req.user.id]
      );

      if (businesses.length === 0) {
        await connection.rollback();

        return res.status(404).json({
          message: "Business not found or you do not own this business"
        });
      }

      const [plans] = await connection.query(
        `SELECT id
         FROM subscription_plans
         WHERE plan_code = 'BASIC'
           AND is_active = 1
         LIMIT 1`
      );

      if (plans.length === 0) {
        await connection.rollback();

        return res.status(500).json({
          message: "Basic subscription plan is not configured"
        });
      }

      const basicPlanId = plans[0].id;

      await connection.query(
        `INSERT INTO business_subscriptions
          (
            business_id,
            plan_id,
            status,
            trial_started_at,
            trial_ends_at,
            current_period_start,
            current_period_end,
            cancel_at_period_end
          )
         VALUES (?, ?, 'ACTIVE', NULL, NULL, NULL, NULL, 0)
         ON DUPLICATE KEY UPDATE
            plan_id = ?,
            status = 'ACTIVE',
            trial_started_at = NULL,
            trial_ends_at = NULL,
            current_period_start = NULL,
            current_period_end = NULL,
            cancel_at_period_end = 0`,
        [businessId, basicPlanId, basicPlanId]
      );

      await connection.commit();

      res.json({
        message: "Business successfully moved to the Basic plan",
        businessId,
        planCode: "BASIC",
        status: "ACTIVE"
      });
    } catch (error) {
      if (connection) {
        await connection.rollback();
      }

      console.error("Select subscription plan error:", error);

      res.status(500).json({
        message: "Unable to update subscription plan"
      });
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

module.exports = router;
