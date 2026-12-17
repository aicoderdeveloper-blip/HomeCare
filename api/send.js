// Vercel serverless function: emails website form submissions through Resend.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   RESEND_API_KEY  Resend API key (starts with "re_")
//   MAIL_TO         Where submissions are delivered. Several addresses can be comma-separated.
//                   While MAIL_FROM uses onboarding@resend.dev, this must be the email address
//                   the Resend account was created with.
//   MAIL_FROM       Sender, e.g. "Hope Beyond Care <onboarding@resend.dev>" for now, and later
//                   "Hope Beyond Care <applications@yourdomain.com>" once a domain is verified in Resend.
//
// The browser sends JSON: { type, fields: [[label, value], ...], replyTo, attachments: [{ filename, content(base64) }] }

// Training requests for a calendar session are also booked into Google Calendar through the booking
// script (BOOKING_SCRIPT_URL + BOOKING_SECRET, see BOOKINGS-SETUP.md). The browser then also sends
// session: { id, startMs } for the chosen session.
const { scriptSettings, callScript } = require("./_bookings");

const FORM_TYPES = {
  application: { title: "Employment application", allowAttachments: true },
  "get-started": { title: "Get Started enquiry", allowAttachments: false },
  training: { title: "Training request", allowAttachments: false },
  contact: { title: "Website message", allowAttachments: false },
};

const MAX_FIELDS = 40;
const MAX_VALUE_LENGTH = 5000;
const MAX_ATTACHMENTS = 2;
const ALLOWED_EXTENSIONS = /\.(pdf|docx?)$/i;
const EMAIL_RE = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const clean = (s, max = MAX_VALUE_LENGTH) => String(s ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);

function buildSubject(type, fields) {
  const get = (...labels) => (fields.find(([l]) => labels.includes(l.toLowerCase())) || [])[1] || "";
  const name =
    get("your name", "name", "full name") ||
    [get("first name"), get("last name")].filter(Boolean).join(" ") ||
    "Website visitor";
  switch (type) {
    case "application":
      return `New application: ${name}${get("position") ? ` – ${get("position")}` : ""}`;
    case "get-started":
      return `New enquiry: ${name}${get("service of interest") ? ` – ${get("service of interest")}` : ""}`;
    case "training":
    {
      // Time slot looks like "Tue, Jan 12, 2027 · 9:00 AM – 1:00 PM · Our office"
      const slot = get("time slot");
      const when = slot && !slot.startsWith("None") ? ` (${slot.split(" · ")[0]})` : "";
      return `Training request: ${get("training requested") || "training"}${when} – ${name}`;
    }
    default:
      return `New message: ${get("subject") ? `${get("subject")} – ` : ""}${name}`;
  }
}

function buildHtml(title, fields, attachmentNames) {
  const rows = fields
    .map(
      ([label, value]) => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e7f0f8;color:#55627a;font-size:13px;width:38%;vertical-align:top">${escapeHtml(label)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e7f0f8;color:#1e293b;font-size:14px;white-space:pre-wrap">${escapeHtml(value || "-")}</td>
      </tr>`
    )
    .join("");
  const files = attachmentNames.length
    ? `<p style="margin:16px 0 0;color:#55627a;font-size:13px">Attached: ${attachmentNames.map(escapeHtml).join(", ")}</p>`
    : "";
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto">
    <div style="background:#244477;color:#fff;padding:18px 20px;border-bottom:4px solid #6c9bcf">
      <div style="font-size:18px;font-weight:bold">${escapeHtml(title)}</div>
      <div style="font-size:12px;opacity:.85;margin-top:4px">Sent from the website contact form</div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-top:8px">${rows}</table>
    ${files}
    <p style="margin:18px 0 0;color:#55627a;font-size:12px">Reply to this email to respond directly to the sender.</p>
  </div>`;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const { RESEND_API_KEY, MAIL_TO, MAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !MAIL_TO) {
    console.error("send: RESEND_API_KEY or MAIL_TO is not set");
    return res.status(500).json({ ok: false, error: "Email is not configured" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: "Invalid JSON" });
    }
  }
  body = body || {};

  // Honeypot: real visitors never fill this hidden field. Pretend success so bots move on.
  if (clean(body.website)) return res.status(200).json({ ok: true });

  const form = FORM_TYPES[body.type];
  if (!form) return res.status(400).json({ ok: false, error: "Unknown form" });

  if (!Array.isArray(body.fields) || body.fields.length === 0) {
    return res.status(400).json({ ok: false, error: "No fields" });
  }
  const fields = body.fields
    .slice(0, MAX_FIELDS)
    .filter((f) => Array.isArray(f) && f.length === 2)
    .map(([label, value]) => [clean(label, 120), clean(value)]);

  const attachments = [];
  if (form.allowAttachments && Array.isArray(body.attachments)) {
    for (const a of body.attachments.slice(0, MAX_ATTACHMENTS)) {
      const filename = clean(a?.filename, 150).replace(/[^\w.\- ()]/g, "_");
      const content = typeof a?.content === "string" ? a.content : "";
      if (!filename || !content || !ALLOWED_EXTENSIONS.test(filename) || !/^[A-Za-z0-9+/=]+$/.test(content)) {
        return res.status(400).json({ ok: false, error: "Invalid attachment" });
      }
      attachments.push({ filename, content });
    }
  }

  const replyTo = clean(body.replyTo, 254);

  // ----- Training: book the place in Google Calendar first -----
  let booked = false;
  const session = body.session;
  if (body.type === "training" && session && typeof session.id === "string" && Number.isFinite(Number(session.startMs))) {
    if (!scriptSettings()) {
      fields.push(["Calendar", "Not added – the booking script isn't connected. Please add this person by hand."]);
    } else {
      const get = (...labels) => (fields.find(([l]) => labels.includes(l.toLowerCase())) || [])[1] || "";
      try {
        const result = await callScript("book", {
          id: clean(session.id, 300),
          startMs: Number(session.startMs),
          name: get("your name", "name"),
          email: replyTo,
          phone: get("phone"),
          org: get("organization", "organisation", "company"),
          people: parseInt(get("number of people"), 10) || 1,
        });
        if (result.code === "full") {
          return res.status(409).json({
            ok: false,
            code: "full",
            error:
              result.spotsLeft > 0
                ? `Sorry, only ${result.spotsLeft} ${result.spotsLeft === 1 ? "place is" : "places are"} left in that session. Please lower the number of people or pick another time.`
                : "Sorry, that session has just filled up. Please pick another time.",
          });
        }
        if (result.code === "gone") {
          return res.status(409).json({
            ok: false,
            code: "gone",
            error: "Sorry, that session was changed or removed. Please pick a time again.",
          });
        }
        if (result.ok) {
          booked = true;
          const of = result.capacity ? ` of ${result.capacity} places` : "";
          fields.push(["Calendar", `Added to Google Calendar – now ${result.booked} booked${of}`]);
        }
      } catch (err) {
        console.error("send: booking script failed:", err.message);
        fields.push(["Calendar", "Not added automatically (the calendar couldn't be reached). Please add this person by hand."]);
      }
    }
  }

  const payload = {
    from: MAIL_FROM || "Website <onboarding@resend.dev>",
    to: MAIL_TO.split(",").map((s) => s.trim()).filter(Boolean),
    subject: buildSubject(body.type, fields),
    html: buildHtml(form.title, fields, attachments.map((a) => a.filename)),
    text: `${form.title}\n\n${fields.map(([l, v]) => `${l}: ${v || "-"}`).join("\n")}`,
  };
  if (EMAIL_RE.test(replyTo)) payload.reply_to = replyTo;
  if (attachments.length) payload.attachments = attachments;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      console.error("send: Resend error", r.status, await r.text());
      // The place is already saved in the calendar with their details, so don't ask them to send it again
      if (booked) return res.status(200).json({ ok: true, booked });
      return res.status(502).json({ ok: false, error: "Email service error" });
    }
    return res.status(200).json({ ok: true, booked });
  } catch (err) {
    console.error("send: request failed", err);
    if (booked) return res.status(200).json({ ok: true, booked });
    return res.status(502).json({ ok: false, error: "Email service unreachable" });
  }
};
