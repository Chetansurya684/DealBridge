
const express = require("express");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

// Get approved reviews and rating summary for a business
router.get("/business/:businessId", async (req, res) => {
  try {
    const businessId = Number(req.params.businessId);

    if (!Number.isInteger(businessId) || businessId <= 0) {
      return res.status(400).json({
        message: "Invalid business ID"
      });
    }

    const [businesses] = await db.query(
      `SELECT id, name
       FROM businesses
       WHERE id = ? AND verification_status = 'APPROVED'`,
      [businessId]
    );

    if (businesses.length === 0) {
      return res.status(404).json({
        message: "Approved business not found"
      });
    }

    const [reviews] = await db.query(
      `SELECT
          r.id,
          r.customer_id,
          r.business_id,
          r.rating,
          r.review_text,
          r.created_at,
          r.updated_at,
          u.full_name AS customer_name
       FROM business_reviews r
       INNER JOIN users u ON u.id = r.customer_id
       WHERE r.business_id = ?
         AND r.status = 'APPROVED'
       ORDER BY r.created_at DESC`,
      [businessId]
    );

    const [summary] = await db.query(
      `SELECT
          COUNT(*) AS total_reviews,
          COALESCE(ROUND(AVG(rating), 1), 0) AS average_rating
       FROM business_reviews
       WHERE business_id = ?
         AND status = 'APPROVED'`,
      [businessId]
    );

    res.json({
      business: businesses[0],
      summary: summary[0],
      reviews
    });
  } catch (error) {
    console.error("Get reviews error:", error);

    res.status(500).json({
      message: "Unable to retrieve business reviews"
    });
  }
});

// Submit a review
router.post("/", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "CUSTOMER") {
      return res.status(403).json({
        message: "Only customers can submit business reviews"
      });
    }

    const businessId = Number(req.body.businessId);
    const rating = Number(req.body.rating);
    const reviewText =
      typeof req.body.reviewText === "string"
        ? req.body.reviewText.trim()
        : "";

    if (!Number.isInteger(businessId) || businessId <= 0) {
      return res.status(400).json({
        message: "Valid business ID is required"
      });
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        message: "Rating must be between 1 and 5"
      });
    }

    if (reviewText.length > 2000) {
      return res.status(400).json({
        message: "Review cannot exceed 2000 characters"
      });
    }

    const [businesses] = await db.query(
      `SELECT id
       FROM businesses
       WHERE id = ? AND verification_status = 'APPROVED'`,
      [businessId]
    );

    if (businesses.length === 0) {
      return res.status(404).json({
        message: "Approved business not found"
      });
    }

    const [result] = await db.query(
      `INSERT INTO business_reviews
       (customer_id, business_id, rating, review_text, status)
       VALUES (?, ?, ?, ?, 'PENDING')`,
      [req.user.id, businessId, rating, reviewText || null]
    );

    res.status(201).json({
      message: "Review submitted successfully. It will appear after admin approval.",
      reviewId: result.insertId,
      status: "PENDING"
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message: "You have already reviewed this business"
      });
    }

    console.error("Submit review error:", error);

    res.status(500).json({
      message: "Unable to submit review"
    });
  }
});

// Edit your own review
router.put("/:id", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "CUSTOMER") {
      return res.status(403).json({
        message: "Only customers can edit reviews"
      });
    }

    const reviewId = Number(req.params.id);
    const rating = Number(req.body.rating);
    const reviewText =
      typeof req.body.reviewText === "string"
        ? req.body.reviewText.trim()
        : "";

    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      return res.status(400).json({
        message: "Invalid review ID"
      });
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        message: "Rating must be between 1 and 5"
      });
    }

    if (reviewText.length > 2000) {
      return res.status(400).json({
        message: "Review cannot exceed 2000 characters"
      });
    }

    const [result] = await db.query(
      `UPDATE business_reviews
       SET rating = ?,
           review_text = ?,
           status = 'PENDING'
       WHERE id = ? AND customer_id = ?`,
      [rating, reviewText || null, reviewId, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: "Review not found or you do not own this review"
      });
    }

    res.json({
      message: "Review updated and sent for admin approval",
      status: "PENDING"
    });
  } catch (error) {
    console.error("Update review error:", error);

    res.status(500).json({
      message: "Unable to update review"
    });
  }
});

// Delete your own review
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "CUSTOMER") {
      return res.status(403).json({
        message: "Only customers can delete reviews"
      });
    }

    const reviewId = Number(req.params.id);

    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      return res.status(400).json({
        message: "Invalid review ID"
      });
    }

    const [result] = await db.query(
      `DELETE FROM business_reviews
       WHERE id = ? AND customer_id = ?`,
      [reviewId, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: "Review not found or you do not own this review"
      });
    }

    res.json({
      message: "Review deleted successfully"
    });
  } catch (error) {
    console.error("Delete review error:", error);

    res.status(500).json({
      message: "Unable to delete review"
    });
  }
});

module.exports = router;
