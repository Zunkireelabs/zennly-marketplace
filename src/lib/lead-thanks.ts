import "server-only";
import { limited } from "@/lib/otp-store";

const SENDERS = ["Yukta", "Manjila"];

const SITE = "https://zennly.io/businesses";

const LOGIN = "https://app.zennly.io/login";

/** The words, once, for both the HTML and the plain-text version. */
const INTRO = [
  "We've received your demo request, and we're glad you're here.",
  "Zennly brings your bookings, your team and your daily payments together in one place, so you can spend your day with your clients.",
];
const HELP = "Have a question? Just reply to this email.";

/** Tables and inline styles: the only layout every inbox keeps. Callers pass letters-only names. */
function html(hello: string, me: string): string {
  const sans = "font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif";
  const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
  const p = (text: string) => `<p style="margin:0 0 20px;${sans};font-size:17px;line-height:1.5;letter-spacing:-.2px;color:#1d1d1f">${text}</p>`;
  // An image, because inboxes drop SVG. The solid green shows where background images are blocked.
  const gradient = `${SITE}/assets/images/email-gradient.jpg`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#ffffff">
<table ${table} style="background:#ffffff"><tr><td align="center" style="padding:24px 16px 48px">
<table ${table} style="max-width:560px">
<tr><td background="${gradient}" bgcolor="#1d3320" style="background:#1d3320 url('${gradient}') center/cover no-repeat;border-radius:20px;padding:36px 32px 40px">
<a href="${SITE}"><img src="${SITE}/assets/images/email-logo-white.png" alt="Zennly" width="96" style="display:block;border:0;color:#ffffff"></a>
<h1 style="margin:112px 0 0;${sans};font-weight:600;font-size:34px;line-height:1.1;letter-spacing:-.8px;color:#ffffff">Thank you for booking&nbsp;a&nbsp;demo.</h1>
</td></tr>
<tr><td style="padding:40px 32px 0">
${[hello, ...INTRO].map(p).join("")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:12px 0 36px"><a href="${LOGIN}" style="display:inline-block;background:#1d3320;color:#ffffff;text-decoration:none;${sans};font-size:17px;font-weight:500;line-height:1;letter-spacing:-.2px;padding:15px 26px;border-radius:980px">Sign in to Zennly</a></td></tr></table>
${p(HELP)}
<p style="margin:0;${sans};font-size:17px;line-height:1.5;letter-spacing:-.2px;color:#1d1d1f">Warm regards,<br><span style="font-weight:600">${me}</span></p>
<p style="margin:48px 0 0;padding-top:20px;border-top:1px solid #d2d2d7;${sans};font-size:13px;line-height:1.5;color:#6e6e73">Zennly &nbsp;&middot;&nbsp; <a href="${SITE}" style="color:#6e6e73;text-decoration:none">zennly.io</a> &nbsp;&middot;&nbsp; <a href="mailto:info@zennly.io" style="color:#6e6e73;text-decoration:none">info@zennly.io</a></p>
</td></tr></table></td></tr></table></body></html>`;
}

/** The automatic thank-you to someone who booked a demo, signed by one of the team. Never affects the form's answer. */
export async function sendLeadThanks(body: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  try {
    const lead = JSON.parse(body);
    const email = String(lead?.email || "").trim().toLowerCase();
    if (lead.form !== "demo" || lead.custom_fields?.lead_stage === "follow_up") return;
    if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) return;
    // Anyone can type anyone's address here: one a day per address, and a cap for everyone.
    if (limited(`lead-thanks:${email}`, 1, 24 * 60 * 60e3) || limited("lead-thanks", 30, 60 * 60e3)) return;
    // Letters only, so the form cannot put a link or a message into mail sent in our name.
    const first = String(lead.full_name || "").trim().split(/\s+/)[0];
    const hello = /^[\p{L}\p{M}'-]{1,30}$/u.test(first) ? `Hi ${first},` : "Hi there,";
    // By address, not at random: the same person always hears from the same name.
    const me = SENDERS[[...email].reduce((sum, c) => sum + c.charCodeAt(0), 0) % SENDERS.length];
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${me} from Zennly <info@zennly.io>`,
        to: [email],
        reply_to: "info@zennly.io",
        subject: hello === "Hi there," ? "Thank you for booking a demo with Zennly" : `${first}, thank you for booking a demo with Zennly`,
        html: html(hello, me),
        text: [hello, ...INTRO, `Sign in to Zennly: ${LOGIN}`, HELP, `Warm regards,\n${me}\nZennly\n${SITE}`].join("\n\n"),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("lead thanks: resend", res.status);
  } catch (e) {
    console.error("lead thanks failed:", e instanceof Error ? e.message : e);
  }
}
