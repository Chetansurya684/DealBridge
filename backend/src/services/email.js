
const nodemailer = require("nodemailer");

function createTransporter() {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.replace(/\s/g, "");

  if (!user || !pass) {
    throw new Error(
      "SMTP_USER or SMTP_PASS is missing from environment variables."
    );
  }

  const port = Number(process.env.SMTP_PORT || 465);

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: {
      user,
      pass
    },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000
  });
}

async function sendBusinessEmailOtp(email, otp) {
  const transporter = createTransporter();
  const from = process.env.EMAIL_FROM || process.env.SMTP_USER;

  try {
    await transporter.verify();

    const result = await transporter.sendMail({
      from: `"DealBridge" <${from}>`,
      to: email,
      subject: "Verify your DealBridge Business Account",
      text: `Your DealBridge verification code is ${otp}. It expires in 10 minutes. Do not share this code with anyone.`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1f2937;">
          <h2 style="color:#087451;">Welcome to DealBridge</h2>
          <p>Thank you for registering as a business owner.</p>
          <p>Use this verification code to activate your account:</p>
          <div style="background:#f0fdf4;padding:18px;text-align:center;border-radius:10px;">
            <h1 style="letter-spacing:8px;color:#087451;margin:0;">${otp}</h1>
          </div>
          <p>This code expires in <strong>10 minutes</strong>.</p>
          <p>Never share this code with anyone.</p>
          <hr style="border:none;border-top:1px solid #e5e7eb;">
          <p style="font-size:12px;color:#6b7280;">DealBridge Account Security</p>
        </div>
      `
    });

    console.log("[DealBridge Email] Email sent successfully:", {
      messageId: result.messageId,
      recipient: email
    });

    return result;
  } catch (error) {
    console.error("[DealBridge Email] SMTP sending failed:", {
      code: error.code,
      message: error.message,
      responseCode: error.responseCode,
      command: error.command
    });

    throw new Error("Email delivery failed. Check backend SMTP logs.");
  } finally {
    transporter.close();
  }
}

// ==========================================
// SEND PASSWORD RESET EMAIL
// ==========================================

async function sendPasswordResetEmail(email, resetUrl) {
  const transporter = createTransporter();
  const from = process.env.EMAIL_FROM || process.env.SMTP_USER;

  try {
    await transporter.verify();

    const result = await transporter.sendMail({
      from: `"DealBridge" <${from}>`,
      to: email,
      subject: "Reset your DealBridge password",

      text: `
We received a request to reset your DealBridge password.

Use the following link to create a new password:

${resetUrl}

This link expires in 15 minutes and can only be used once.

If you did not request this change, you can safely ignore this email.
Your existing password will remain unchanged.

DealBridge Account Security
      `.trim(),

      html: `
        <div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;padding:28px;color:#1f2937;background:#ffffff;">
          <div style="text-align:center;margin-bottom:24px;">
            <h1 style="color:#087451;margin:0;font-size:28px;">DealBridge</h1>
            <p style="color:#6b7280;font-size:13px;margin-top:6px;">Account Security</p>
          </div>

          <h2 style="font-size:22px;color:#111827;">Reset your password</h2>

          <p style="line-height:1.7;">
            We received a request to reset the password associated with
            your DealBridge account.
          </p>

          <p style="line-height:1.7;">
            Click the button below to choose a new password.
          </p>

          <div style="text-align:center;margin:30px 0;">
            <a
              href="${resetUrl}"
              style="display:inline-block;background:#087451;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-weight:bold;"
            >
              Reset My Password
            </a>
          </div>

          <p style="font-size:14px;color:#374151;line-height:1.7;">
            This link expires in <strong>15 minutes</strong> and can
            only be used once.
          </p>

          <p style="font-size:14px;color:#6b7280;line-height:1.7;">
            If you did not request a password reset, ignore this email.
            Your existing password will remain unchanged.
          </p>

          <hr style="border:none;border-top:1px solid #e5e7eb;margin:28px 0;">

          <p style="font-size:12px;color:#9ca3af;text-align:center;">
            DealBridge Account Security<br>
            This is an automated email. Please do not reply.
          </p>
        </div>
      `
    });

    console.log("[DealBridge Email] Password reset email sent:", {
      messageId: result.messageId,
      recipient: email
    });

    return result;
  } catch (error) {
    console.error("[DealBridge Email] Password reset email failed:", {
      code: error.code,
      message: error.message,
      responseCode: error.responseCode,
      command: error.command
    });

    throw new Error("Password reset email delivery failed.");
  } finally {
    transporter.close();
  }
}

module.exports = {
  sendBusinessEmailOtp,
  sendPasswordResetEmail
};
