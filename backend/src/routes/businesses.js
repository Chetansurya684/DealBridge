
const express = require("express");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

// Register a new business
router.post("/", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "BUSINESS_OWNER") {
      return res.status(403).json({
        message: "Only business owners can register businesses"
      });
    }

    const {
      name,
      categoryId,
      description,
      phone,
      email,
      address,
      city,
      state,
      postalCode,
      latitude,
      longitude
    } = req.body;

    if (
      !name || !phone || !address ||
      latitude === undefined || longitude === undefined
    ) {
      return res.status(400).json({
        message: "Business name, phone, address and GPS coordinates are required"
      });
    }

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < -90 || lat > 90 || lng < -180 || lng > 180
    ) {
      return res.status(400).json({
        message: "Invalid GPS coordinates"
      });
    }

    const [result] = await db.query(
      `INSERT INTO businesses
      (owner_id, category_id, name, description, phone, email,
       address, city, state, postal_code, latitude, longitude)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        categoryId || null,
        name.trim(),
        description || null,
        phone,
        email || null,
        address,
        city || null,
        state || null,
        postalCode || null,
        lat,
        lng
      ]
    );

    res.status(201).json({
      message: "Business submitted for admin approval",
      businessId: result.insertId,
      status: "PENDING"
    });
  } catch (error) {
    console.error("Business registration error:", error);
    res.status(500).json({
      message: "Business registration failed"
    });
  }
});

// Get my businesses
router.get("/mine", authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT * FROM businesses WHERE owner_id = ? ORDER BY id DESC",
      [req.user.id]
    );

    res.json({ businesses: rows });
  } catch (error) {
    res.status(500).json({ message: "Unable to retrieve businesses" });
  }
});

module.exports = router;
