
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
    // Check Gmail SMTP connection and authentication.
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

module.exports = { sendBusinessEmailOtp };
