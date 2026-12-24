// Sends "we missed you" messages to the parents of absent students, by email (free, Brevo or Gmail)
// and by SMS (Brevo SMS credits) where a mobile number is on file.
// Called by the school site with the teacher's own login token; the database checks the caller is staff
// and returns the contacts. Students marked "away" are skipped.
// Netlify environment variables (tricks-stream):
//   BREVO_API_KEY, BREVO_SENDER       email through Brevo (free 300/day)
//   BREVO_SMS_SENDER                  SMS sender name, max 11 letters, e.g. "SDSchool" (needs Brevo SMS credits)
//   GMAIL_USER, GMAIL_APP_PASSWORD    optional email fallback
import nodemailer from "nodemailer";

const SUPABASE_URL = "https://imizhitnfetrbugmsqwm.supabase.co";
const SUPABASE_KEY = "sb_publishable_WRR2RnDU3RMgGPgLK8ZqcA_SZEjuZ48";
const ALLOWED = ["https://selfdevelopmentschool.netlify.app", "capacitor://localhost", "https://localhost", "http://localhost"];
const cors = (o) => ({ "Access-Control-Allow-Origin": ALLOWED.includes(o) ? o : ALLOWED[0], "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" });
const json = (o, s, origin) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...cors(origin) } });
const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fill = (t, v) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));

// Australian mobiles: 04xx xxx xxx -> +614xxxxxxxx
function normPhone(p) {
  let s = String(p || "").replace(/[^\d+]/g, "");
  if (!s) return "";
  if (s.startsWith("+")) return s;
  if (s.startsWith("04") && s.length === 10) return "+61" + s.slice(1);
  if (s.startsWith("61")) return "+" + s;
  return s;
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "POST only" }, 405, origin);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not logged in" }, 401, origin);
  let b; try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400, origin); }
  const items = Array.isArray(b.items) ? b.items.slice(0, 300) : [];   // [{ student, name }]
  if (!items.length) return json({ error: "Nobody to message" }, 400, origin);
  const course = b.course || "class", date = b.date || "";
  const subjectT = b.subject || "We missed {first} today";
  const emailT = b.message || "Hi,\n\nWe missed {first} at {course} today ({date}). We hope everything is OK and we look forward to seeing them next week!\n\nSelf-Development School";
  const smsT = b.sms || "Hi, we missed {first} at {course} today. Hope to see them next week! - Self-Development School";

  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/absence_contacts`, {
    method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ students: items.map((i) => i.student) }),
  });
  if (!r.ok) { const t = await r.text(); return json({ error: /absence_contacts/.test(t) ? "Run SQL step 30 in Supabase first" : "Not allowed" }, 403, origin); }
  const contacts = (await r.json()) || [];

  const brevoKey = process.env.BREVO_API_KEY, brevoFrom = process.env.BREVO_SENDER, smsFrom = process.env.BREVO_SMS_SENDER;
  const gUser = process.env.GMAIL_USER, gPass = process.env.GMAIL_APP_PASSWORD;
  const canEmail = !!((brevoKey && brevoFrom) || (gUser && gPass)), canSms = !!(brevoKey && smsFrom);
  const gmail = !brevoKey && gUser && gPass ? nodemailer.createTransport({ service: "gmail", auth: { user: gUser, pass: gPass } }) : null;
  const today = new Date().toISOString().slice(0, 10);

  const results = [];
  for (const it of items) {
    const first = String(it.name || "").split(" ")[0] || "your child";
    const v = { name: it.name || first, first, course, date };
    const mine = contacts.filter((c) => c.student_id === it.student);
    const res = { student: it.student, name: it.name, emailed: [], texted: [], failed: [], skipped: null, pending: [] };
    const away = mine.map((c) => c.away_until).find(Boolean);
    if (away && away >= (date || today)) { res.skipped = "away until " + away; results.push(res); continue; }
    if (!mine.length) { res.skipped = "no parent contact"; results.push(res); continue; }
    const emails = [...new Set(mine.map((c) => c.email).filter(Boolean))];
    const phones = [...new Set(mine.map((c) => normPhone(c.phone)).filter(Boolean))];
    const subject = fill(subjectT, v), text = fill(emailT, v);
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#1e1e1e"><div style="background:#00627A;color:#fff;padding:12px 16px;font-weight:bold">Self-Development School</div><div style="padding:16px;border:1px solid #d8dbdf;border-top:none;white-space:pre-line">${esc(text)}</div></div>`;
    for (const to of emails) {
      if (!canEmail) { res.pending.push({ type: "email", to, subject, text }); continue; }
      try {
        if (brevoKey && brevoFrom) {
          const x = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": brevoKey, "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ sender: { name: "Self-Development School", email: brevoFrom }, to: [{ email: to }], subject, htmlContent: html, textContent: text }) });
          if (!x.ok) throw new Error((await x.text()).slice(0, 160));
        } else await gmail.sendMail({ from: `"Self-Development School" <${gUser}>`, to, subject, text, html });
        res.emailed.push(to);
      } catch (e) { res.failed.push(to + ": " + (e.message || e)); }
    }
    for (const to of phones) {
      if (!canSms) { res.pending.push({ type: "sms", to, text: fill(smsT, v) }); continue; }
      try {
        const x = await fetch("https://api.brevo.com/v3/transactionalSMS/send", { method: "POST", headers: { "api-key": brevoKey, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ sender: smsFrom.slice(0, 11), recipient: to, content: fill(smsT, v), type: "transactional" }) });
        if (!x.ok) throw new Error((await x.text()).slice(0, 160));
        res.texted.push(to);
      } catch (e) { res.failed.push(to + ": " + (e.message || e)); }
    }
    results.push(res);
  }
  return json({ ok: true, canEmail, canSms, results }, 200, origin);
};

export const config = { path: "/absence-notify" };
