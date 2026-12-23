import "server-only";
import { limited } from "@/lib/otp-store";

const TO = (process.env.LEAD_ALERT_TO || "info@zennly.io,info@zunkireelabs.com").split(",").map((a) => a.trim());
const FROM = process.env.OTP_FROM || "Zennly <noreply@zennly.io>";

/** Emails the team about a trial, demo or contact form. Plain text: the visitor typed every value. True only if it was sent. */
export async function sendLeadAlert(body: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  try {
    const lead = JSON.parse(body);
    const fields: Record<string, unknown> = lead?.custom_fields ?? {};
    // The trial form's optional follow-up is the same person again: it goes to New leads, not to the inbox.
    if (!["demo", "trial", "contact"].includes(lead?.form) || !lead.full_name || fields.lead_stage === "follow_up") return false;
    // One cap for everyone, so a flood cannot fill the team's inbox or use up the sending quota.
    if (limited("lead-alert", 30, 60 * 60e3)) return false;
    const business = String(fields.business_name || "no business name").replace(/\s+/g, " ").slice(0, 120);
    const lines = Object.entries({ Name: lead.full_name, Email: lead.email, Phone: lead.phone, ...fields })
      .filter(([, value]) => value)
      .map(([label, value]) => `${label.replace(/_/g, " ")}: ${String(value)}`);
    const email = String(lead.email || "");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM,
        to: TO,
        subject: lead.form === "contact" ? `New contact message: ${String(lead.full_name).replace(/\s+/g, " ").slice(0, 120)}` : `New ${lead.form === "demo" ? "demo request" : "free trial"}: ${business}`,
        text: lines.join("\n"),
        ...(/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email) && { reply_to: email }),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("lead alert: resend", res.status);
    return res.ok;
  } catch (e) {
    console.error("lead alert failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
