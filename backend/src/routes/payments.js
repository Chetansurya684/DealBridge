
const express = require("express");
const crypto = require("crypto");

const db = require("../config/db");
const razorpay = require("../config/razorpay");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

function requireBusinessOwner(req, res, next) {
  if (!req.user || req.user.role !== "BUSINESS_OWNER") {
    return res.status(403).json({
      message: "Business owner access required"
    });
  }

  next();
}

// Create a Razorpay order for Growth or Premium.
router.post(
  "/manual/create-order",
  authenticateToken,
  requireBusinessOwner,
  async (req, res) => {
    let connection;

    try {
      const businessId = Number(req.body.businessId);
      const planCode = String(req.body.planCode || "")
        .trim()
        .toUpperCase();

      if (!Number.isInteger(businessId) || businessId <= 0) {
        return res.status(400).json({
          message: "Valid business ID is required"
        });
      }

      if (!["GROWTH", "PREMIUM"].includes(planCode)) {
        return res.status(400).json({
          message: "Only Growth and Premium plans can be purchased online"
        });
      }

      connection = await db.getConnection();
      await connection.beginTransaction();

      const [businesses] = await connection.query(
        `SELECT id, name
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
        `SELECT id, plan_code, plan_name, monthly_price
         FROM subscription_plans
         WHERE plan_code = ?
           AND is_active = 1
         LIMIT 1`,
        [planCode]
      );

      if (plans.length === 0 || Number(plans[0].monthly_price) <= 0) {
        await connection.rollback();

        return res.status(400).json({
          message: "Selected subscription plan is unavailable"
        });
      }

      const plan = plans[0];

      // Find the existing subscription.
      let [subscriptions] = await connection.query(
        `SELECT id, status, razorpay_subscription_id
         FROM business_subscriptions
         WHERE business_id = ?
         FOR UPDATE`,
        [businessId]
      );

      // Create a Basic subscription only if one does not exist.
      // Existing trials are never reset here.
      if (subscriptions.length === 0) {
        const [basicPlans] = await connection.query(
          `SELECT id
           FROM subscription_plans
           WHERE plan_code = 'BASIC'
             AND is_active = 1
           LIMIT 1`
        );

        if (basicPlans.length === 0) {
          throw new Error("Basic subscription plan is not configured");
        }

        const [insertResult] = await connection.query(
          `INSERT INTO business_subscriptions
            (business_id, plan_id, status)
           VALUES (?, ?, 'ACTIVE')`,
          [businessId, basicPlans[0].id]
        );

        subscriptions = [{
          id: insertResult.insertId,
          status: "ACTIVE",
          razorpay_subscription_id: null
        }];
      }

      const subscription = subscriptions[0];

      // Do not mix manual billing with an existing automatic subscription.
      if (subscription.razorpay_subscription_id) {
        await connection.rollback();

        return res.status(409).json({
          message: "An automatic subscription already exists. Manage or cancel it before starting manual billing."
        });
      }

      await connection.commit();

      const amountInPaise = Math.round(
        Number(plan.monthly_price) * 100
      );

      const receipt = `db_${businessId}_${Date.now()}`;

      // The amount is taken from the database, never from the browser.
      const order = await razorpay.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt,
        notes: {
          business_id: String(businessId),
          subscription_id: String(subscription.id),
          plan_code: planCode
        }
      });

      await db.query(
        `INSERT INTO subscription_payments
          (
            business_id,
            business_subscription_id,
            plan_code,
            payment_method,
            amount,
            currency,
            payment_status,
            razorpay_order_id
          )
         VALUES (?, ?, ?, 'MANUAL', ?, 'INR', 'CREATED', ?)`,
        [
          businessId,
          subscription.id,
          planCode,
          plan.monthly_price,
          order.id
        ]
      );

      return res.status(201).json({
        message: "Payment order created successfully",
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        businessId,
        businessName: businesses[0].name,
        planCode,
        planName: plan.plan_name
      });
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Order transaction rollback error:", rollbackError);
        }
      }

      console.error("Create payment order error:", error);

      return res.status(500).json({
        message: "Unable to create payment order"
      });
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

// Verify a successful Razorpay Checkout payment.
router.post(
  "/manual/verify",
  authenticateToken,
  requireBusinessOwner,
  async (req, res) => {
    let connection;

    try {
      const orderId = String(
        req.body.razorpay_order_id || ""
      ).trim();

      const paymentId = String(
        req.body.razorpay_payment_id || ""
      ).trim();

      const signature = String(
        req.body.razorpay_signature || ""
      ).trim();

      if (!orderId || !paymentId || !signature) {
        return res.status(400).json({
          message: "Razorpay payment details are required"
        });
      }

      // Find the locally-created order and verify business ownership.
      const [records] = await db.query(
        `SELECT
           sp.id AS payment_record_id,
           sp.business_id,
           sp.business_subscription_id,
           sp.plan_code,
           sp.amount,
           sp.payment_status,
           sp.razorpay_payment_id,
           b.name AS business_name,
           b.owner_id
         FROM subscription_payments sp
         JOIN businesses b
           ON b.id = sp.business_id
         WHERE sp.razorpay_order_id = ?
           AND b.owner_id = ?
         LIMIT 1`,
        [orderId, req.user.id]
      );

      if (records.length === 0) {
        return res.status(404).json({
          message: "Payment order not found"
        });
      }

      const record = records[0];

      // Verify the Checkout signature using the server-side secret.
      const expectedSignature = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");

      const expectedBuffer = Buffer.from(expectedSignature, "hex");
      const suppliedBuffer = Buffer.from(signature, "hex");

      if (
        suppliedBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)
      ) {
        return res.status(400).json({
          message: "Invalid payment signature"
        });
      }

      // Verify the payment directly with Razorpay.
      const gatewayPayment = await razorpay.payments.fetch(paymentId);

      if (
        gatewayPayment.order_id !== orderId ||
        gatewayPayment.currency !== "INR" ||
        gatewayPayment.amount !== Math.round(Number(record.amount) * 100)
      ) {
        return res.status(400).json({
          message: "Payment details do not match the original order"
        });
      }

      // Only captured payments can activate a paid subscription.
      if (gatewayPayment.status !== "captured") {
        return res.status(409).json({
          message: "Payment has not been captured yet. Subscription is not activated.",
          paymentStatus: gatewayPayment.status
        });
      }

      connection = await db.getConnection();
      await connection.beginTransaction();

      const [lockedPayments] = await connection.query(
        `SELECT id, payment_status, razorpay_payment_id
         FROM subscription_payments
         WHERE id = ?
         FOR UPDATE`,
        [record.payment_record_id]
      );

      if (lockedPayments.length === 0) {
        await connection.rollback();

        return res.status(404).json({
          message: "Payment record not found"
        });
      }

      const lockedPayment = lockedPayments[0];

      // Make repeated verification requests safe.
      if (lockedPayment.payment_status === "CAPTURED") {
        await connection.commit();

        return res.json({
          message: "Payment was already verified",
          paymentStatus: "CAPTURED",
          planCode: record.plan_code
        });
      }

      if (
        lockedPayment.razorpay_payment_id &&
        lockedPayment.razorpay_payment_id !== paymentId
      ) {
        await connection.rollback();

        return res.status(409).json({
          message: "A different payment is already linked to this order"
        });
      }

      const [plans] = await connection.query(
        `SELECT id
         FROM subscription_plans
         WHERE plan_code = ?
           AND is_active = 1
         LIMIT 1`,
        [record.plan_code]
      );

      if (plans.length === 0) {
        throw new Error("The purchased subscription plan is unavailable");
      }

      await connection.query(
        `UPDATE subscription_payments
         SET
           payment_status = 'CAPTURED',
           razorpay_payment_id = ?,
           paid_at = NOW()
         WHERE id = ?`,
        [paymentId, record.payment_record_id]
      );

      // Activate the paid plan only after signature and gateway verification.
      // The existing trial is replaced only after successful payment.
      await connection.query(
        `UPDATE business_subscriptions
         SET
           plan_id = ?,
           status = 'ACTIVE',
           trial_started_at = NULL,
           trial_ends_at = NULL,
           current_period_start = NOW(),
           current_period_end = DATE_ADD(NOW(), INTERVAL 1 MONTH),
           cancel_at_period_end = 0,
           payment_method = 'MANUAL',
           razorpay_customer_id = NULL
         WHERE id = ?
           AND business_id = ?`,
        [
          plans[0].id,
          record.business_subscription_id,
          record.business_id
        ]
      );

      await connection.commit();

      return res.json({
        message: "Payment verified and subscription activated successfully",
        paymentStatus: "CAPTURED",
        businessId: record.business_id,
        businessName: record.business_name,
        planCode: record.plan_code,
        status: "ACTIVE"
      });
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Payment verification rollback error:", rollbackError);
        }
      }

      console.error("Verify payment error:", error);

      return res.status(500).json({
        message: "Unable to verify payment"
      });
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);

module.exports = router;
