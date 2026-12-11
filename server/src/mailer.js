// server/src/mailer.js - transactional email through Resend's HTTP API (no extra dependency).
//
//   RESEND_API_KEY   required to actually send. Without it nothing is sent: in development the
//                    message is printed to the console so the flow can be tried locally; in
//                    production a warning is logged (the link is NOT logged).
//   MAIL_FROM        sender, e.g. "Declare <no-reply@yourdomain.com>". Resend only delivers to
//                    other people from a domain you have verified in their dashboard.
//   RESEND_API_URL   test hook, ignored in production.

const isProduction = () => process.env.NODE_ENV === "production";

function apiBase() {
  const override = process.env.RESEND_API_URL;
  return !isProduction() && override ? override.replace(/\/+$/, "") : "https://api.resend.com";
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/**
 * @returns {Promise<{sent: boolean, reason?: string}>} Resolves for "not configured";
 *          throws if Resend rejects the message or cannot be reached.
 */
export async function sendMail({ to, subject, text, html }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (isProduction()) {
      console.warn("[mail] RESEND_API_KEY is not set; email was not sent");
    } else {
      console.log(`[mail:dev] To: ${to}\nSubject: ${subject}\n${text}`);
    }
    return { sent: false, reason: "not_configured" };
  }
  const from = process.env.MAIL_FROM || "Declare <onboarding@resend.dev>";
  const res = await fetch(`${apiBase()}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    // Status only: the response body can echo the recipient address
    throw new Error(`Resend rejected the message (HTTP ${res.status})`);
  }
  return { sent: true };
}

export function verificationEmail({ displayName, link }) {
  const name = escapeHtml(displayName || "there");
  const safeLink = escapeHtml(link);
  return {
    subject: "Confirm your email for Declare",
    text:
      `Hi ${displayName || "there"},\n\nConfirm your email address to finish setting up your Declare account:\n\n${link}\n\n` +
      `This link works once and expires in 24 hours. If you did not create a Declare account, you can ignore this email.`,
    html:
      `<p>Hi ${name},</p><p>Confirm your email address to finish setting up your Declare account:</p>` +
      `<p><a href="${safeLink}">Confirm my email</a></p>` +
      `<p style="color:#666;font-size:13px">This link works once and expires in 24 hours. ` +
      `If you did not create a Declare account, you can ignore this email.</p>`,
  };
}
