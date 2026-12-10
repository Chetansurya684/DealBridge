
const express = require("express");
const crypto = require("crypto");

const db = require("../config/db");

const router = express.Router();

function verifyWebhookSignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !signature || !secret) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(signature, "hex");

  return (
    receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
  );
}

// Razorpay sends the original raw JSON body.
// This route must receive express.raw() before express.json().
router.post("/", async (req, res) => {
  let connection;

  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers["x-razorpay-signature"];
    const eventId = req.headers["x-razorpay-event-id"];

    if (!webhookSecret) {
      console.error("Razorpay webhook secret is not configured");

      return res.status(500).json({
        message: "Webhook configuration is incomplete"
      });
    }

    if (!eventId || !signature || !Buffer.isBuffer(req.body)) {
      return res.status(400).json({
        message: "Invalid webhook request"
      });
    }

    if (!verifyWebhookSignature(req.body, signature, webhookSecret)) {
      return res.status(400).json({
        message: "Invalid webhook signature"
      });
    }

    let event;

    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch (error) {
      return res.status(400).json({
        message: "Invalid webhook JSON"
      });
    }

    if (!event.event) {
      return res.status(400).json({
        message: "Webhook event type is missing"
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    // Insert the event first. The unique event ID prevents duplicate processing.
    try {
      await connection.query(
        `INSERT INTO razorpay_webhook_events
          (event_id, event_type)
         VALUES (?, ?)`,
        [eventId, event.event]
      );
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") {
        await connection.rollback();

        return res.status(200).json({
          received: true,
          duplicate: true
        });
      }

      throw error;
    }

    const paymentEntity =
      event.payload &&
      event.payload.payment &&
      event.payload.payment.entity;

    if (
      event.event === "payment.captured" &&
      paymentEntity &&
      paymentEntity.order_id
    ) {
      const orderId = paymentEntity.order_id;
      const paymentId = paymentEntity.id;

      const [payments] = await connection.query(
        `SELECT
           id,
           business_id,
           business_subscription_id,
           plan_code,
           amount,
           payment_status
         FROM subscription_payments
         WHERE razorpay_order_id = ?
           AND payment_method = 'MANUAL'
         LIMIT 1
         FOR UPDATE`,
        [orderId]
      );

      if (payments.length > 0) {
        const payment = payments[0];

        const expectedAmount = Math.round(
          Number(payment.amount) * 100
        );

        if (
          paymentEntity.status === "captured" &&
          paymentEntity.currency === "INR" &&
          paymentEntity.amount === expectedAmount
        ) {
          if (payment.payment_status !== "CAPTURED") {
            const [plans] = await connection.query(
              `SELECT id
               FROM subscription_plans
               WHERE plan_code = ?
                 AND is_active = 1
               LIMIT 1`,
              [payment.plan_code]
            );

            if (plans.length === 0) {
              throw new Error("Paid subscription plan not found");
            }

            await connection.query(
              `UPDATE subscription_payments
               SET
                 payment_status = 'CAPTURED',
                 razorpay_payment_id = ?,
                 paid_at = NOW()
               WHERE id = ?
                 AND payment_status <> 'CAPTURED'`,
              [paymentId, payment.id]
            );

            const [updateResult] = await connection.query(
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
                 AND business_id = ?
                 AND razorpay_subscription_id IS NULL`,
              [
                plans[0].id,
                payment.business_subscription_id,
                payment.business_id
              ]
            );

            if (updateResult.affectedRows !== 1) {
              throw new Error(
                "Unable to activate the manually paid subscription"
              );
            }
          }
        }
      }
    }

    if (
      event.event === "payment.failed" &&
      paymentEntity &&
      paymentEntity.order_id
    ) {
      await connection.query(
        `UPDATE subscription_payments
         SET payment_status = 'FAILED'
         WHERE razorpay_order_id = ?
           AND payment_method = 'MANUAL'
           AND payment_status = 'CREATED'`,
        [paymentEntity.order_id]
      );
    }

    await connection.commit();

    return res.status(200).json({
      received: true
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Webhook rollback error:", rollbackError);
      }
    }

    console.error("Razorpay webhook error:", error);

    return res.status(500).json({
      message: "Webhook processing failed"
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

module.exports = router;
