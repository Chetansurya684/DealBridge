
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../config/db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

const OTP_EXPIRY_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_SENDS_PER_DAY = 5;

function createToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function normalizeIndianMobile(phone) {
  const digits = String(phone || "").replace(/\D/g, "");

  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }

  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }

  return null;
}

function getMsg91Config() {
  const authKey = process.env.MSG91_AUTH_KEY;
  const templateId = process.env.MSG91_TEMPLATE_ID;

  if (!authKey || !templateId) {
    throw new Error("MSG91 configuration is missing");
  }

  return { authKey, templateId };
}

async function sendBusinessOtp(phone) {
  const { authKey, templateId } = getMsg91Config();

  const params = new URLSearchParams({
    template_id: templateId,
    mobile: phone,
    otp_length: "6",
    otp_expiry: String(OTP_EXPIRY_MINUTES),
    realTimeResponse: "1"
  });

  const response = await fetch(
    `https://control.msg91.com/api/v5/otp?${params.toString()}`,
    {
      method: "POST",
      headers: {
        authkey: authKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({})
    }
  );

  const result = await response.json();

  if (!response.ok || result.type !== "success") {
    console.error("MSG91 send OTP failed:", result);
    throw new Error("Unable to send OTP SMS");
  }

  return result;
}

async function verifyBusinessOtp(phone, otp) {
  const { authKey } = getMsg91Config();

  const params = new URLSearchParams({
    mobile: phone,
    otp
  });

  const response = await fetch(
    `https://control.msg91.com/api/v5/otp/verify?${params.toString()}`,
    {
      method: "GET",
      headers: {
        authkey: authKey
      }
    }
  );

  const result = await response.json();

  return response.ok && result.type === "success";
}

async function createOtpRecord(userId, phone, requestId) {
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await db.query(
    `INSERT INTO business_registration_otps
      (user_id, phone, provider_request_id, expires_at)
     VALUES (?, ?, ?, ?)`,
    [userId, phone, requestId || null, expiresAt]
  );
}

// REGISTER CUSTOMER OR BUSINESS OWNER
router.post("/register", async (req, res) => {
  try {
    const { fullName, email, phone, password, role } = req.body;

    if (!fullName || !email || !password) {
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
    const allowedRoles = ["CUSTOMER", "BUSINESS_OWNER"];
    const selectedRole = role || "CUSTOMER";

    if (!allowedRoles.includes(selectedRole)) {
      return res.status(400).json({
        message: "Invalid registration role"
      });
    }

    let normalizedPhone = phone ? String(phone).trim() : null;

    if (selectedRole === "BUSINESS_OWNER") {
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

    const [result] = await db.query(
      `INSERT INTO users
       (full_name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?)`,
      [
        fullName.trim(),
        normalizedEmail,
        normalizedPhone,
        passwordHash,
        selectedRole
      ]
    );

    const user = {
      id: result.insertId,
      full_name: fullName.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      role: selectedRole
    };

    // Customer registration remains unchanged.
    if (selectedRole === "CUSTOMER") {
      const token = createToken(user);

      return res.status(201).json({
        message: "Registration successful",
        token,
        user
      });
    }

    // Business owners must verify their mobile before receiving a token.
    await createOtpRecord(user.id, normalizedPhone, null);

    try {
      const otpResult = await sendBusinessOtp(normalizedPhone);

      await db.query(
        `UPDATE business_registration_otps
         SET provider_request_id = ?
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 1`,
        [otpResult.request_id || null, user.id]
      );

      return res.status(201).json({
        message: "Account created. OTP sent to your mobile number.",
        requiresOtpVerification: true,
        userId: user.id,
        phone: normalizedPhone
      });
    } catch (smsError) {
      console.error("Business registration SMS error:", smsError.message);

      return res.status(201).json({
        message: "Account created, but OTP could not be sent. Please use Resend OTP.",
        requiresOtpVerification: true,
        otpSent: false,
        userId: user.id,
        phone: normalizedPhone
      });
    }

  } catch (error) {
    console.error("Registration error:", error);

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

// VERIFY BUSINESS OWNER OTP
router.post("/verify-business-otp", async (req, res) => {
  try {
    const userId = Number(req.body.userId);
    const otp = String(req.body.otp || "").trim();

    if (!Number.isInteger(userId) || userId <= 0 || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        message: "Enter a valid six-digit OTP"
      });
    }

    const [users] = await db.query(
      `SELECT id, full_name, email, phone, role, phone_verified_at
       FROM users
       WHERE id = ? AND role = 'BUSINESS_OWNER'`,
      [userId]
    );

    if (users.length === 0) {
      return res.status(404).json({
        message: "Business owner account not found"
      });
    }

    const user = users[0];

    if (user.phone_verified_at) {
      return res.status(400).json({
        message: "Mobile number is already verified"
      });
    }

    const [otpRows] = await db.query(
      `SELECT id, phone, attempts
       FROM business_registration_otps
       WHERE user_id = ?
         AND verified_at IS NULL
         AND expires_at > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [userId]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({
        message: "OTP expired. Please request a new OTP."
      });
    }

    const otpRecord = otpRows[0];

    if (otpRecord.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({
        message: "Too many incorrect attempts. Please request a new OTP."
      });
    }

    const isValid = await verifyBusinessOtp(otpRecord.phone, otp);

    if (!isValid) {
      await db.query(
        `UPDATE business_registration_otps
         SET attempts = attempts + 1
         WHERE id = ?`,
        [otpRecord.id]
      );

      return res.status(400).json({
        message: "Incorrect or expired OTP"
      });
    }

    await db.query(
      `UPDATE users
       SET phone_verified_at = NOW()
       WHERE id = ? AND phone_verified_at IS NULL`,
      [userId]
    );

    await db.query(
      `UPDATE business_registration_otps
       SET verified_at = NOW()
       WHERE id = ?`,
      [otpRecord.id]
    );

    const token = createToken(user);

    return res.json({
      message: "Mobile number verified successfully. Registration completed.",
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role
      }
    });

  } catch (error) {
    console.error("OTP verification error:", error);

    return res.status(500).json({
      message: "Unable to verify OTP. Please try again."
    });
  }
});

// RESEND BUSINESS OWNER OTP
router.post("/resend-business-otp", async (req, res) => {
  try {
    const userId = Number(req.body.userId);

    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({
        message: "Valid user ID is required"
      });
    }

    const [users] = await db.query(
      `SELECT id, phone, phone_verified_at
       FROM users
       WHERE id = ? AND role = 'BUSINESS_OWNER'`,
      [userId]
    );

    if (users.length === 0) {
      return res.status(404).json({
        message: "Business owner account not found"
      });
    }

    const user = users[0];

    if (user.phone_verified_at) {
      return res.status(400).json({
        message: "Mobile number is already verified"
      });
    }

    const [otpHistory] = await db.query(
      `SELECT id, created_at
       FROM business_registration_otps
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 1`,
      [userId]
    );

    if (otpHistory.length === 0) {
      return res.status(400).json({
        message: "No OTP request found. Please register again."
      });
    }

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

    const [dailyCount] = await db.query(
      `SELECT COUNT(*) AS total
       FROM business_registration_otps
       WHERE user_id = ?
         AND created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)`,
      [userId]
    );

    if (Number(dailyCount[0].total) >= OTP_MAX_SENDS_PER_DAY) {
      return res.status(429).json({
        message: "Daily OTP limit reached. Please try again tomorrow."
      });
    }

    await createOtpRecord(userId, user.phone, null);

    try {
      const otpResult = await sendBusinessOtp(user.phone);

      await db.query(
        `UPDATE business_registration_otps
         SET provider_request_id = ?
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 1`,
        [otpResult.request_id || null, userId]
      );

      return res.json({
        message: "A new OTP has been sent to your mobile number."
      });
    } catch (smsError) {
      console.error("Resend OTP SMS error:", smsError.message);

      return res.status(502).json({
        message: "Unable to send OTP right now. Please try again later."
      });
    }

  } catch (error) {
    console.error("Resend OTP error:", error);

    return res.status(500).json({
      message: "Unable to resend OTP"
    });
  }
});

// LOGIN
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required"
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

    // Only business accounts that entered the new OTP flow are restricted.
    if (user.role === "BUSINESS_OWNER" && !user.phone_verified_at) {
      const [pendingOtp] = await db.query(
        `SELECT id
         FROM business_registration_otps
         WHERE user_id = ?
         LIMIT 1`,
        [user.id]
      );

      if (pendingOtp.length > 0) {
        return res.status(403).json({
          message: "Please verify your mobile number before logging in.",
          requiresOtpVerification: true
        });
      }
    }

    const token = createToken(user);

    return res.json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role
      }
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      message: "Login failed"
    });
  }
});

// GET CURRENT LOGGED-IN USER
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

    return res.json({ user: rows[0] });

  } catch (error) {
    console.error("Current user error:", error);

    return res.status(500).json({
      message: "Unable to retrieve user"
    });
  }
});

module.exports = router;
