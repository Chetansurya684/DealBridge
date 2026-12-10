
const express = require("express");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

// Business owner creates a deal with subscription-based limits
router.post("/", authenticateToken, async (req, res) => {
  let connection;

  try {
    if (req.user.role !== "BUSINESS_OWNER") {
      return res.status(403).json({
        message: "Only business owners can create deals"
      });
    }

    const {
      businessId,
      title,
      description,
      discountType,
      discountValue,
      terms,
      startsAt,
      expiresAt,
      totalClaimLimit
    } = req.body;

    const id = Number(businessId);

    if (
      !Number.isInteger(id) ||
      id <= 0 ||
      !title ||
      !title.trim() ||
      !discountType ||
      !startsAt ||
      !expiresAt
    ) {
      return res.status(400).json({
        message: "Business, title, discount type and dates are required"
      });
    }

    if (!["PERCENTAGE", "FIXED", "SPECIAL"].includes(discountType)) {
      return res.status(400).json({
        message: "Invalid discount type"
      });
    }

    const numericDiscount = Number(discountValue);

    if (
      discountType !== "SPECIAL" &&
      (
        discountValue === undefined ||
        discountValue === null ||
        !Number.isFinite(numericDiscount) ||
        numericDiscount <= 0
      )
    ) {
      return res.status(400).json({
        message: "A valid discount value is required"
      });
    }

    if (
      discountType === "PERCENTAGE" &&
      numericDiscount > 100
    ) {
      return res.status(400).json({
        message: "Percentage discount cannot exceed 100"
      });
    }

    const start = new Date(startsAt);
    const expiry = new Date(expiresAt);

    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(expiry.getTime()) ||
      expiry <= start
    ) {
      return res.status(400).json({
        message: "Invalid deal dates"
      });
    }

    let claimLimit = null;

    if (totalClaimLimit !== undefined && totalClaimLimit !== null && totalClaimLimit !== "") {
      claimLimit = Number(totalClaimLimit);

      if (!Number.isInteger(claimLimit) || claimLimit <= 0) {
        return res.status(400).json({
          message: "Total claim limit must be a positive whole number"
        });
      }
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    // Lock the business row to prevent simultaneous requests
    // from bypassing the subscription deal limit.
    const [businesses] = await connection.query(
      `SELECT id, name
       FROM businesses
       WHERE id = ?
         AND owner_id = ?
         AND verification_status = 'APPROVED'
       FOR UPDATE`,
      [id, req.user.id]
    );

    if (businesses.length === 0) {
      await connection.rollback();

      return res.status(403).json({
        message: "Approved business not found for this owner"
      });
    }

    // Find the Basic plan.
    const [basicPlans] = await connection.query(
      `SELECT id, max_active_deals
       FROM subscription_plans
       WHERE plan_code = 'BASIC'
         AND is_active = 1
       LIMIT 1`
    );

    if (basicPlans.length === 0) {
      await connection.rollback();

      return res.status(500).json({
        message: "Basic subscription plan is not configured"
      });
    }

    const basicPlan = basicPlans[0];

    // Expire overdue trials and paid subscriptions.
    // Paid subscriptions without a valid end date are also
    // downgraded for safety.
    await connection.query(
      `UPDATE business_subscriptions
       SET
         plan_id = ?,
         status = 'EXPIRED',
         cancel_at_period_end = 0
       WHERE business_id = ?
         AND (
           (
             status = 'TRIALING'
             AND (
               trial_ends_at IS NULL
               OR trial_ends_at <= NOW()
             )
           )
           OR
           (
             status = 'ACTIVE'
             AND plan_id <> ?
             AND (
               current_period_end IS NULL
               OR current_period_end <= NOW()
             )
           )
         )`,
      [basicPlan.id, id, basicPlan.id]
    );

    // Get the current subscription.
    const [subscriptions] = await connection.query(
      `SELECT
         bs.status,
         bs.trial_ends_at,
         bs.current_period_end,
         sp.plan_code,
         sp.plan_name,
         sp.max_active_deals
       FROM business_subscriptions bs
       JOIN subscription_plans sp ON bs.plan_id = sp.id
       WHERE bs.business_id = ?
       LIMIT 1
       FOR UPDATE`,
      [id]
    );

    let planCode = "BASIC";
    let planName = "Basic";
    let dealLimit = Number(basicPlan.max_active_deals);

    if (subscriptions.length > 0) {
      const subscription = subscriptions[0];

      // Only a valid trial or active subscription can use
      // its selected plan's entitlements.
      if (
        subscription.status === "TRIALING" &&
        subscription.trial_ends_at &&
        new Date(subscription.trial_ends_at).getTime() > Date.now()
      ) {
        planCode = subscription.plan_code;
        planName = subscription.plan_name;
        dealLimit = Number(subscription.max_active_deals);
      } else if (
        subscription.status === "ACTIVE" &&
        (
          subscription.plan_code === "BASIC" ||
          (
            subscription.current_period_end &&
            new Date(subscription.current_period_end).getTime() > Date.now()
          )
        )
      ) {
        planCode = subscription.plan_code;
        planName = subscription.plan_name;
        dealLimit = Number(subscription.max_active_deals);
      }
    }

    // Count pending and active deals.
    // Rejected, paused and expired deals do not consume slots.
    const [[dealCount]] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM deals
       WHERE business_id = ?
         AND status IN ('PENDING', 'ACTIVE')`,
      [id]
    );

    const currentDeals = Number(dealCount.total);

    if (currentDeals >= dealLimit) {
      await connection.rollback();

      return res.status(403).json({
        message: `Your ${planName} plan allows a maximum of ${dealLimit} pending and active deals. Upgrade your subscription to create more deals.`,
        planCode,
        planName,
        dealLimit,
        currentDeals,
        remainingDeals: 0
      });
    }

    // Create the deal.
    const [result] = await connection.query(
      `INSERT INTO deals
       (
         business_id,
         title,
         description,
         discount_type,
         discount_value,
         terms,
         starts_at,
         expires_at,
         total_claim_limit,
         status
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [
        id,
        title.trim(),
        description || null,
        discountType,
        discountType === "SPECIAL" ? null : numericDiscount,
        terms || null,
        startsAt,
        expiresAt,
        claimLimit
      ]
    );

    await connection.commit();

    res.status(201).json({
      message: "Deal submitted for admin approval",
      dealId: result.insertId,
      status: "PENDING",
      planCode,
      planName,
      dealLimit,
      currentDeals: currentDeals + 1,
      remainingDeals: Math.max(0, dealLimit - currentDeals - 1)
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Create deal error:", error);

    res.status(500).json({
      message: "Unable to create deal"
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

// Discover nearby active deals
router.get("/nearby", async (req, res) => {
  try {
    const latitude = Number(req.query.latitude);
    const longitude = Number(req.query.longitude);

    const radius = Math.min(
      Math.max(Number(req.query.radius) || 5, 1),
      50
    );

    if (
      req.query.latitude === undefined ||
      req.query.longitude === undefined ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({
        message: "Valid latitude and longitude are required"
      });
    }

    const [deals] = await db.query(
      `SELECT
        d.id AS deal_id,
        d.title,
        d.description,
        d.discount_type,
        d.discount_value,
        d.terms,
        d.starts_at,
        d.expires_at,
        b.id AS business_id,
        b.name AS business_name,
        b.address,
        b.city,
        b.phone,
        b.latitude,
        b.longitude,
        c.name AS category,
        (
          6371 * ACOS(
            LEAST(1, GREATEST(-1,
              COS(RADIANS(?)) *
              COS(RADIANS(b.latitude)) *
              COS(RADIANS(b.longitude) - RADIANS(?)) +
              SIN(RADIANS(?)) *
              SIN(RADIANS(b.latitude))
            ))
          )
        ) AS distance_km
      FROM deals d
      JOIN businesses b ON d.business_id = b.id
      LEFT JOIN categories c ON b.category_id = c.id
      WHERE d.status = 'ACTIVE'
        AND b.verification_status = 'APPROVED'
        AND d.starts_at <= NOW()
        AND d.expires_at >= NOW()
      HAVING distance_km <= ?
      ORDER BY distance_km ASC`,
      [latitude, longitude, latitude, radius]
    );

    res.json({
      radiusKm: radius,
      count: deals.length,
      deals
    });
  } catch (error) {
    console.error("Nearby deals error:", error);

    res.status(500).json({
      message: "Unable to find nearby deals"
    });
  }
});

// Business owner views their deals
router.get("/mine", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "BUSINESS_OWNER") {
      return res.status(403).json({
        message: "Business owner access required"
      });
    }

    const [deals] = await db.query(
      `SELECT d.*, b.name AS business_name
       FROM deals d
       JOIN businesses b ON d.business_id = b.id
       WHERE b.owner_id = ?
       ORDER BY d.created_at DESC`,
      [req.user.id]
    );

    res.json({ deals });
  } catch (error) {
    console.error("My deals error:", error);

    res.status(500).json({
      message: "Unable to retrieve your deals"
    });
  }
});

module.exports = router;
