// Emails an announcement to the parents of a course's students.
// Called by the school site with the teacher's own login token: the database checks the caller is staff
// and returns only parents linked to the given students. Mail goes out through the school's Gmail account.
// Set up (Netlify > tricks-stream > Site configuration > Environment variables):
//   GMAIL_USER          the Gmail address to send from
//   GMAIL_APP_PASSWORD  a Google "app password" for that account (Google Account > Security > App passwords)
// Without them it answers {setup:true} and the site opens your own email app instead.
import nodemailer from "nodemailer";

const SUPABASE_URL = "https://imizhitnfetrbugmsqwm.supabase.co";
const SUPABASE_KEY = "sb_publishable_WRR2RnDU3RMgGPgLK8ZqcA_SZEjuZ48";
const ALLOWED = ["https://selfdevelopmentschool.netlify.app", "capacitor://localhost", "https://localhost", "http://localhost"];

const cors = (origin) => ({
  "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (o, status, origin) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...cors(origin) } });
const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "POST only" }, 405, origin);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not logged in" }, 401, origin);
  let body; try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400, origin); }
  const { title, html, text, students, course } = body || {};
  if (!title || !Array.isArray(students) || !students.length) return json({ error: "Nothing to send" }, 400, origin);

  // ask the database, as the teacher, for the parents' emails (it refuses anyone who is not staff)
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/parent_emails`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ students: students.slice(0, 2000) }),
  });
  if (!r.ok) { const t = await r.text(); return json({ error: /parent_emails/.test(t) ? "Run SQL step 29 in Supabase first" : "Not allowed" }, r.status === 404 ? 400 : 403, origin); }
  const parents = (await r.json()) || [];
  if (!parents.length) return json({ ok: true, sent: 0, emails: [] }, 200, origin);
  const emails = [...new Set(parents.map((p) => p.email).filter(Boolean))];

  const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return json({ setup: true, emails }, 200, origin);

  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  const page = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#1e1e1e">
    <div style="background:#00627A;color:#fff;padding:14px 18px;font-weight:bold">Self-Development School${course ? " · " + esc(course) : ""}</div>
    <div style="padding:18px;border:1px solid #d8dbdf;border-top:none"><h2 style="margin:0 0 12px">${esc(title)}</h2>${html || esc(text)}
    <p style="color:#61676d;font-size:12px;margin-top:24px">You get this because you are linked as a parent at Self-Development School.</p></div></div>`;
  let sent = 0;
  for (let i = 0; i < emails.length; i += 50) {                 // Gmail: send in batches, parents in Bcc so they don't see each other
    const batch = emails.slice(i, i + 50);
    await transport.sendMail({ from: `"Self-Development School" <${user}>`, to: user, bcc: batch, subject: title, html: page, text: (text || "") + "\n\nSelf-Development School" });
    sent += batch.length;
  }
  return json({ ok: true, sent }, 200, origin);
};

export const config = { path: "/parent-mail" };
