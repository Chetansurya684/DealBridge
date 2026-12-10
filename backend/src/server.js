
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const db = require("./config/db");

const authRoutes = require("./routes/auth");
const businessRoutes = require("./routes/businesses");
const adminRoutes = require("./routes/admin");
const dealRoutes = require("./routes/deals");
const couponRoutes = require("./routes/coupons");
const subscriptionRoutes = require("./routes/subscriptions");
const paymentRoutes = require("./routes/payments");
const paymentWebhookRoutes = require("./routes/paymentWebhooks");
const reviewRoutes = require("./routes/reviews");

const app = express();

// CORS configuration
app.use(cors({
  origin: [
    "http://localhost:5173",
    "http://127.0.0.1:5173"
  ]
}));

// IMPORTANT: Razorpay webhook must receive the raw request body.
// Register it before express.json().
app.use(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  paymentWebhookRoutes
);

// JSON middleware
app.use(express.json({ limit: "2mb" }));

// Root endpoint
app.get("/", (req, res) => {
  res.json({
    message: "Welcome to DealBridge API",
    status: "Running",
    version: "1.0.0"
  });
});

// Database health check
app.get("/api/health", async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT DATABASE() AS database_name"
    );

    res.json({
      status: "OK",
      database: rows[0].database_name
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      status: "ERROR",
      message: "Database connection failed"
    });
  }
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/businesses", businessRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/deals", dealRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/reviews", reviewRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    message: "API endpoint not found"
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Server error:", err);

  res.status(500).json({
    message: "Internal server error"
  });
});

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log("==================================");
  console.log("       DEALBRIDGE API SERVER      ");
  console.log("==================================");
  console.log(`Server: http://localhost:${PORT}`);
  console.log("Authentication: /api/auth");
  console.log("Businesses: /api/businesses");
  console.log("Admin: /api/admin");
  console.log("Deals: /api/deals");
  console.log("Coupons: /api/coupons");
  console.log("Subscriptions: /api/subscriptions");
  console.log("Payments: /api/payments");
  console.log("Reviews: /api/reviews");
  console.log("Webhook: /api/payments/webhook");
  console.log("==================================");
});
