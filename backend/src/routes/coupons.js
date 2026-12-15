
const express = require("express");
const crypto = require("crypto");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

// Customer claims a coupon
router.post("/claim/:dealId", authenticateToken, async (req, res) => {
  if (req.user.role !== "CUSTOMER") {
    return res.status(403).json({
      message: "Only customers can claim coupons"
    });
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [deals] = await connection.query(
      `SELECT d.id, d.business_id, d.total_claim_limit
       FROM deals d
       JOIN businesses b ON b.id = d.business_id
       WHERE d.id = ?
         AND d.status = 'ACTIVE'
         AND b.verification_status = 'APPROVED'
         AND d.starts_at <= NOW()
         AND d.expires_at >= NOW()
       FOR UPDATE`,
      [req.params.dealId]
    );

    if (deals.length === 0) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(404).json({
        message: "Deal is unavailable or expired"
      });
    }

    const deal = deals[0];

    const [existing] = await connection.query(
      `SELECT id, coupon_code, status
       FROM coupons
       WHERE deal_id = ?
         AND customer_id = ?
         AND status IN ('CLAIMED', 'REDEEMED')
       LIMIT 1`,
      [deal.id, req.user.id]
    );

    if (existing.length > 0) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(409).json({
        message: "You have already claimed this deal",
        coupon: existing[0]
      });
    }

    if (deal.total_claim_limit !== null) {
      const [[count]] = await connection.query(
        `SELECT COUNT(*) AS total
         FROM coupons
         WHERE deal_id = ?
           AND status IN ('CLAIMED', 'REDEEMED')`,
        [deal.id]
      );

      if (count.total >= deal.total_claim_limit) {
        await connection.rollback();
        transactionStarted = false;

        return res.status(409).json({
          message: "Deal claim limit reached"
        });
      }
    }

    const couponCode =
      "DB-" + crypto.randomBytes(6).toString("hex").toUpperCase();

    const [result] = await connection.query(
      `INSERT INTO coupons (deal_id, customer_id, coupon_code)
       VALUES (?, ?, ?)`,
      [deal.id, req.user.id, couponCode]
    );

    await connection.commit();
    transactionStarted = false;

    return res.status(201).json({
      message: "Coupon claimed successfully",
      coupon: {
        id: result.insertId,
        couponCode,
        dealId: deal.id,
        status: "CLAIMED"
      }
    });
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
    }

    console.error("Coupon claim error:", error);

    return res.status(500).json({
      message: "Unable to claim coupon"
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

// Customer views their coupons
router.get("/mine", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "CUSTOMER") {
      return res.status(403).json({
        message: "Customer access required"
      });
    }

    const [coupons] = await db.query(
      `SELECT
         c.id,
         c.coupon_code,
         c.status,
         c.claimed_at,
         c.redeemed_at,
         d.id AS deal_id,
         d.title AS deal_title,
         b.id AS business_id,
         b.name AS business_name,
         b.address
       FROM coupons c
       JOIN deals d ON c.deal_id = d.id
       JOIN businesses b ON d.business_id = b.id
       WHERE c.customer_id = ?
       ORDER BY c.claimed_at DESC`,
      [req.user.id]
    );

    return res.json({ coupons });
  } catch (error) {
    console.error("Get customer coupons error:", error);

    return res.status(500).json({
      message: "Unable to retrieve coupons"
    });
  }
});

// Business owner securely verifies and redeems a coupon
router.post("/redeem", authenticateToken, async (req, res) => {
  if (req.user.role !== "BUSINESS_OWNER") {
    return res.status(403).json({
      message: "Business owner access required"
    });
  }

  const couponCode =
    typeof req.body?.couponCode === "string"
      ? req.body.couponCode.trim().toUpperCase()
      : "";

  if (!couponCode) {
    return res.status(400).json({
      message: "Coupon code is required"
    });
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    // Lock the matching coupon row so simultaneous scans cannot
    // redeem the same coupon at the same time.
    const [coupons] = await connection.query(
      `SELECT
         c.id,
         c.coupon_code,
         c.status,
         d.title AS deal_title,
         b.name AS business_name
       FROM coupons c
       JOIN deals d ON c.deal_id = d.id
       JOIN businesses b ON d.business_id = b.id
       WHERE c.coupon_code = ?
         AND c.status = 'CLAIMED'
         AND b.owner_id = ?
         AND b.verification_status = 'APPROVED'
         AND d.status = 'ACTIVE'
         AND d.starts_at <= NOW()
         AND d.expires_at >= NOW()
       LIMIT 1
       FOR UPDATE`,
      [couponCode, req.user.id]
    );

    if (coupons.length === 0) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(400).json({
        message:
          "Invalid, expired, already redeemed, or unauthorized coupon"
      });
    }

    const coupon = coupons[0];

    const [result] = await connection.query(
      `UPDATE coupons
       SET status = 'REDEEMED',
           redeemed_at = NOW()
       WHERE id = ?
         AND status = 'CLAIMED'`,
      [coupon.id]
    );

    if (result.affectedRows !== 1) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(409).json({
        message: "This coupon has already been redeemed"
      });
    }

    await connection.commit();
    transactionStarted = false;

    return res.json({
      message: "Coupon redeemed successfully",
      coupon: {
        couponCode: coupon.coupon_code,
        dealTitle: coupon.deal_title,
        businessName: coupon.business_name,
        status: "REDEEMED"
      }
    });
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
    }

    console.error("Coupon redemption error:", error);

    return res.status(500).json({
      message: "Unable to redeem coupon"
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

module.exports = router;
