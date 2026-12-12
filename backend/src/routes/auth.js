
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const db = require("../config/db");
const authenticateToken = require("../middleware/auth");
const { sendBusinessEmailOtp } = require("../services/email");

const router = express.Router();

const OTP_EXPIRY_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_SENDS_PER_DAY = 5;

const VERIFIABLE_ROLES = ["CUSTOMER", "BUSINESS_OWNER"];

// ==========================================
// JWT TOKEN
// ==========================================

function createToken(user) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is missing from environment variables.");
  }

  return jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// ==========================================
// NORMALIZE INDIAN MOBILE NUMBER
// ==========================================

function normalizeIndianMobile(phone) {
  const digits = String(phone || "").replace(/\D/g, "");

  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }

  if (
    digits.length === 12 &&
    digits.startsWith("91") &&
    /^[6-9]/.test(digits.slice(2))
  ) {
    return digits;
  }

  return null;
}

// ==========================================
// OTP FUNCTIONS
// ==========================================

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(otp) {
  return crypto.createHash("sha256").update(otp).digest("hex");
}

function safeOtpCompare(enteredOtp, storedHash) {
  const enteredHash = Buffer.from(hashOtp(enteredOtp), "hex");
  const expectedHash = Buffer.from(storedHash, "hex");

  return (
    enteredHash.length === expectedHash.length &&
    crypto.timingSafeEqual(enteredHash, expectedHash)
  );
}

// ==========================================
// CREATE OTP RECORD
// ==========================================

async function createEmailOtpRecord(userId, email) {
  const otp = generateOtp();
  const otpHash = hashOtp(otp);

  const expiresAt = new Date(
    Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000
  );

  const [result] = await db.query(
    `INSERT INTO business_email_otps
      (user_id, email, otp_hash, attempts, expires_at)
     VALUES (?, ?, ?, 0, ?)`,
    [userId, email, otpHash, expiresAt]
  );

  return {
    id: result.insertId,
    otp
  };
}

// ==========================================
// SEND OTP EMAIL
// ==========================================

async function sendEmailOtp(userId, email) {
  console.log("[DealBridge Auth] Preparing email OTP:", email);

  const record = await createEmailOtpRecord(userId, email);

  try {
    await sendBusinessEmailOtp(email, record.otp);

    console.log("[DealBridge Auth] OTP email delivered:", email);
  } catch (error) {
    try {
      await db.query(
        "DELETE FROM business_email_otps WHERE id = ?",
        [record.id]
      );
    } catch (deleteError) {
      console.error(
        "[DealBridge Auth] Failed to clean up OTP record:",
        deleteError
      );
    }

    console.error("[DealBridge Auth] EMAIL DELIVERY ERROR:", {
      code: error.code,
      message: error.message,
      responseCode: error.responseCode,
      command: error.command
    });

    throw error;
  }
}

// ==========================================
// GET CUSTOMER OR BUSINESS OWNER
// ==========================================

async function getPendingVerificationUser(userId) {
  const [users] = await db.query(
    `SELECT id, full_name, email, phone, role, email_verified_at
     FROM users
     WHERE id = ?
       AND role IN ('CUSTOMER', 'BUSINESS_OWNER')`,
    [userId]
  );

  return users.length ? users[0] : null;
}

// ==========================================
// PUBLIC USER DATA
// ==========================================

function publicUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    role: user.role
  };
}

// ==========================================
// REGISTER CUSTOMER OR BUSINESS OWNER
// ==========================================

router.post("/register", async (req, res) => {
  try {
    const { fullName, email, phone, password, role } = req.body;

    if (
      typeof fullName !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !fullName.trim() ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        message: "Full name, email and password are required"
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: "Password must contain at least 8 characters"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const selectedRole = role || "CUSTOMER";

    if (!VERIFIABLE_ROLES.includes(selectedRole)) {
      return res.status(400).json({
        message: "Invalid registration role"
      });
    }

    let normalizedPhone = null;

    if (phone && String(phone).trim()) {
      normalizedPhone = normalizeIndianMobile(phone);

      if (!normalizedPhone) {
        return res.status(400).json({
          message: "Enter a valid 10-digit Indian mobile number"
        });
      }
    }

    const [existing] = await db.query(
      "SELECT id FROM users WHERE email = ?",
      [normalizedEmail]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: "Email is already registered"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const fullNameValue = fullName.trim();

    const [result] = await db.query(
      `INSERT INTO users
        (full_name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?)`,
      [
        fullNameValue,
        normalizedEmail,
        normalizedPhone,
        passwordHash,
        selectedRole
      ]
    );

    const userId = result.insertId;

    // CUSTOMER AND BUSINESS OWNER:
    // Both accounts require email OTP verification.
    try {
      await sendEmailOtp(userId, normalizedEmail);

      return res.status(201).json({
        message: "Verification code sent to your email.",
        requiresEmailVerification: true,
        otpSent: true,
        userId,
        email: normalizedEmail
      });
    } catch (emailError) {
      console.error(
        "[DealBridge Auth] Registration email failed:",
        emailError
      );

      return res.status(201).json({
        message:
          "Account created, but the verification email could not be sent. Please use Resend OTP.",
        requiresEmailVerification: true,
        otpSent: false,
        userId,
        email: normalizedEmail
      });
    }
  } catch (error) {
    console.error("[DealBridge Auth] Registration error:", error);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message: "Email is already registered"
      });
    }

    return res.status(500).json({
      message: "Registration failed"
    });
  }
});

// ==========================================
// VERIFY CUSTOMER OR BUSINESS OWNER EMAIL OTP
// ==========================================

router.post("/verify-business-email-otp", async (req, res) => {
  try {
    const userId = Number(req.body.userId);
    const otp = String(req.body.otp || "").trim();

    if (
      !Number.isInteger(userId) ||
      userId <= 0 ||
      !/^\d{6}$/.test(otp)
    ) {
      return res.status(400).json({
        message: "Enter a valid six-digit OTP"
      });
    }

    const user = await getPendingVerificationUser(userId);

    if (!user) {
      return res.status(404).json({
        message: "Account not found"
      });
    }

    if (user.email_verified_at) {
      return res.status(400).json({
        message: "Email is already verified. Please log in."
      });
    }

    const [otpRows] = await db.query(
      `SELECT id, otp_hash, attempts
       FROM business_email_otps
       WHERE user_id = ?
         AND verified_at IS NULL
         AND expires_at > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [userId]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({
        message: "OTP expired or not found. Please request a new OTP."
      });
    }

    const otpRecord = otpRows[0];

    if (Number(otpRecord.attempts) >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({
        message: "Too many incorrect attempts. Please request a new OTP."
      });
    }

    if (!safeOtpCompare(otp, otpRecord.otp_hash)) {
      await db.query(
        `UPDATE business_email_otps
         SET attempts = attempts + 1
         WHERE id = ?`,
        [otpRecord.id]
      );

      return res.status(400).json({
        message: "Incorrect OTP"
      });
    }

    await db.query(
      `UPDATE users
       SET email_verified_at = NOW()
       WHERE id = ? AND email_verified_at IS NULL`,
      [userId]
    );

    await db.query(
      `UPDATE business_email_otps
       SET verified_at = NOW()
       WHERE id = ?`,
      [otpRecord.id]
    );

    // CUSTOMER:
    // Verification completes registration, but does not log the user in.
    if (user.role === "CUSTOMER") {
      return res.json({
        success: true,
        emailVerified: true,
        requiresLogin: true,
        role: "CUSTOMER",
        message:
          "Email verified successfully! Your Customer account is activated. Please log in."
      });
    }

    // BUSINESS OWNER:
    // Preserve the existing automatic login after OTP verification.
    const token = createToken(user);

    return res.json({
      message:
        "Email verified successfully. Your business account is activated.",
      token,
      user: publicUser(user)
    });
  } catch (error) {
    console.error("[DealBridge Auth] OTP verification error:", error);

    return res.status(500).json({
      message: "Unable to verify OTP. Please try again."
    });
  }
});

// ==========================================
// RESEND CUSTOMER OR BUSINESS OWNER EMAIL OTP
// ==========================================

router.post("/resend-business-email-otp", async (req, res) => {
  console.log("[DealBridge Auth] Resend OTP request received.");

  try {
    const userId = Number(req.body.userId);

    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({
        message: "Valid user ID is required"
      });
    }

    const user = await getPendingVerificationUser(userId);

    if (!user) {
      return res.status(404).json({
        message: "Account not found"
      });
    }

    if (user.email_verified_at) {
      return res.status(400).json({
        message: "Email is already verified. Please log in."
      });
    }

    // RESEND COOLDOWN
    const [otpHistory] = await db.query(
      `SELECT id, created_at
       FROM business_email_otps
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 1`,
      [userId]
    );

    if (otpHistory.length > 0) {
      const lastOtp = otpHistory[0];

      const secondsSinceLastSend =
        (Date.now() - new Date(lastOtp.created_at).getTime()) / 1000;

      if (secondsSinceLastSend < OTP_RESEND_COOLDOWN_SECONDS) {
        const waitSeconds = Math.ceil(
          OTP_RESEND_COOLDOWN_SECONDS - secondsSinceLastSend
        );

        return res.status(429).json({
          message: `Please wait ${waitSeconds} seconds before requesting another OTP.`
        });
      }
    }

    // MAXIMUM FIVE OTP REQUESTS IN 24 HOURS
    const [dailyCount] = await db.query(
      `SELECT COUNT(*) AS total
       FROM business_email_otps
       WHERE user_id = ?
         AND created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)`,
      [userId]
    );

    if (Number(dailyCount[0].total) >= OTP_MAX_SENDS_PER_DAY) {
      return res.status(429).json({
        message: "Daily OTP limit reached. Please try again tomorrow."
      });
    }

    console.log(
      "[DealBridge Auth] Attempting to send OTP to:",
      user.email
    );

    await sendEmailOtp(user.id, user.email);

    console.log("[DealBridge Auth] Resend completed successfully.");

    return res.json({
      success: true,
      message: "A new verification code has been sent to your email."
    });
  } catch (error) {
    console.error("[DealBridge Auth] RESEND EMAIL OTP FAILED:", {
      code: error.code,
      message: error.message,
      responseCode: error.responseCode,
      command: error.command,
      stack: error.stack
    });

    return res.status(502).json({
      message:
        "Unable to send verification email right now. Please try again later."
    });
  }
});

// ==========================================
// LOGIN WITH ROLE VERIFICATION
// ==========================================

router.post("/login", async (req, res) => {
  try {
    const { email, password, role } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        message: "Email and password are required"
      });
    }

    const allowedRoles = ["CUSTOMER", "BUSINESS_OWNER", "ADMIN"];

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        message: "Please select a valid account type."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const [rows] = await db.query(
      "SELECT * FROM users WHERE email = ?",
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        message: "Invalid email or password"
      });
    }

    const user = rows[0];

    const passwordMatch = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatch) {
      return res.status(401).json({
        message: "Invalid email or password"
      });
    }

    if (user.role !== role) {
      const messages = {
        CUSTOMER:
          "This account is not registered as a Customer. Please select the correct login type.",
        BUSINESS_OWNER:
          "This account is not registered as a Business Owner. Please select the correct login type.",
        ADMIN:
          "This account does not have administrator access."
      };

      return res.status(403).json({
        message: messages[role]
      });
    }

    // Both Customers and Business Owners must verify their email.
    if (
      VERIFIABLE_ROLES.includes(user.role) &&
      !user.email_verified_at
    ) {
      return res.status(403).json({
        message: "Please verify your email address before logging in.",
        requiresEmailVerification: true,
        userId: user.id,
        email: user.email
      });
    }

    const token = createToken(user);

    return res.json({
      message: "Login successful",
      token,
      user: publicUser(user)
    });
  } catch (error) {
    console.error("[DealBridge Auth] Login error:", error);

    return res.status(500).json({
      message: "Login failed"
    });
  }
});

// ==========================================
// GET CURRENT LOGGED-IN USER
// ==========================================

router.get("/me", authenticateToken, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id, full_name, email, phone, role, created_at
       FROM users
       WHERE id = ?`,
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: "User not found"
      });
    }

    return res.json({
      user: rows[0]
    });
  } catch (error) {
    console.error("[DealBridge Auth] Current user error:", error);

    return res.status(500).json({
      message: "Unable to retrieve user"
    });
  }
});

module.exports = router;
