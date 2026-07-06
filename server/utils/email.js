const nodemailer = require('nodemailer');

let smtpTransporter = null;
function getSmtpTransporter() {
  if (smtpTransporter) return smtpTransporter;
  smtpTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: false,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
  return smtpTransporter;
}

/**
 * Sends a real email to the user's inbox. Configure ONE provider in .env:
 *   - RESEND_API_KEY (recommended, simplest)
 *   - SMTP_HOST/SMTP_USER/SMTP_PASS (Gmail App Password etc.)
 * No dev/terminal fallback anymore — OTPs must land in the real inbox.
 */
async function sendEmail({ to, subject, html }) {
  if (process.env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'LAN Chat <onboarding@resend.dev>',
        to,
        subject,
        html
      })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Resend failed (${res.status}): ${body}`);
    }
    return res.json();
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER) {
    const transporter = getSmtpTransporter();
    return transporter.sendMail({
      from: process.env.EMAIL_FROM || `"LAN Chat" <${process.env.SMTP_USER}>`,
      to,
      subject,
      html
    });
  }

  throw new Error(
    'No email provider configured. Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in server/.env'
  );
}

function otpEmailHTML({ name, otp }) {
  return `
    <div style="font-family:'Segoe UI',sans-serif;max-width:420px;margin:auto;padding:32px;background:#0f172a;color:#e2e8f0;border-radius:16px">
      <h2 style="color:#818cf8;margin:0 0 8px">LAN Chat</h2>
      <p style="margin:0 0 24px;color:#94a3b8">Email Verification</p>
      <p>Hi <strong>${name}</strong>, your verification code is:</p>
      <div style="background:#1e293b;padding:28px;text-align:center;border-radius:12px;margin:24px 0">
        <span style="font-size:38px;font-weight:bold;letter-spacing:10px;color:#818cf8">${otp}</span>
      </div>
      <p style="color:#94a3b8;font-size:13px">This code expires in 10 minutes. Do not share it with anyone.</p>
    </div>
  `;
}

module.exports = { sendEmail, otpEmailHTML };
