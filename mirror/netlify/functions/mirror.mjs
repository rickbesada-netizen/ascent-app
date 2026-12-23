// Ascent mirror: shows YOUR OWN website (set in the UPSTREAM setting) from this address, with the protection script added.
// Everything the site asks for goes through here, so search, tabs, scripts and data all work as if the site were here.
// Only Ascent Academy and Tricks Stream may show it inside a frame.
import { readFileSync } from "node:fs";

const FRAMERS = "'self' https://selfdevelopmentschool.netlify.app https://tricks-stream.netlify.app";
const TEXT = /^(text\/html|text\/css|text\/javascript|application\/javascript|application\/x-javascript|application\/json|application\/manifest\+json|text\/plain|application\/xml|text\/xml|image\/svg\+xml)/i;
const DROP_REQ = new Set(["host", "connection", "accept-encoding", "content-length", "origin", "referer", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-nf-client-connection-ip", "x-nf-account-id", "x-nf-site-id", "x-nf-request-id", "x-nf-geo", "forwarded", "via", "cdn-loop", "x-country", "x-language"]);
const DROP_RES = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "content-security-policy", "content-security-policy-report-only", "x-frame-options", "set-cookie", "strict-transport-security", "report-to", "nel"]);

let lockdown = "";
try { lockdown = readFileSync(new URL("./lockdown-src.txt", import.meta.url), "utf8"); } catch { try { lockdown = readFileSync("netlify/functions/lockdown-src.txt", "utf8"); } catch { lockdown = ""; } }

// Known ad / pop-under networks. Their <script> and <iframe> tags are taken out of the page before it is shown.
const AD_HOSTS = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.[a-z.]+|amazon-adsystem\.com|adnxs\.com|popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|adsterra\.com|adsterratools\.com|highperformanceformat\.com|profitablegatecpm\.com|effectivegatecpm\.com|exoclick\.com|exosrv\.com|juicyads\.com|onclickads\.net|onclkds\.com|hilltopads\.net|adcash\.com|mgid\.com|taboola\.com|outbrain\.com|revcontent\.com|a-ads\.com|clickadu\.com|trafficstars\.com|tsyndicate\.com|monetag\.com|ad-maven\.com|admaven\.com|bidvertiser\.com|clickaine\.com|pushground\.com|richads\.com|galaksion\.com|adskeeper\.com|zeroredirect\d*\.com|dolohen\.com|acint\.net)$/i;
export function stripAds(html, base) {
  const bad = (src) => { try { return AD_HOSTS.test(new URL(src.replace(/&amp;/g, "&"), base).hostname); } catch { return false; } };
  html = html.replace(/<script\b[^>]*\bsrc=(["']?)([^"'\s>]+)\1[^>]*>\s*<\/script>/gi, (m, q, src) => (bad(src) ? "" : m));
  html = html.replace(/<iframe\b[^>]*\bsrc=(["']?)([^"'\s>]+)\1[^>]*>[\s\S]*?<\/iframe>/gi, (m, q, src) => (bad(src) ? "" : m));
  return html;
}

const cache = new Map();
async function upstreamFromTricks(id) {   // the website address you pasted in Tricks Stream for this page (Embed pages > Use the mirror)
  const k = id || "";
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.v;
  try { const r = await fetch("https://tricks-stream.netlify.app/mirror-config" + (id ? "?id=" + id : ""), { headers: { "cache-control": "no-cache" } }); const j = await r.json(); cache.set(k, { at: Date.now(), v: String(j.upstream || ""), hide: Array.isArray(j.hide) ? j.hide : [], trust: !!j.trust }); } catch { cache.set(k, { at: Date.now() - 50000, v: hit ? hit.v : "" }); }
  return cache.get(k).v;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const note = (msg, status = 200) => new Response(`<!doctype html><meta charset="utf-8"><body style="font:16px system-ui;padding:32px;background:#111;color:#fff">${msg}</body>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": `frame-ancestors ${FRAMERS}` } });

export function rewriteText(text, up, mirrorOrigin) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const host = up.host;
  text = text.replace(new RegExp(esc(up.origin), "g"), mirrorOrigin);
  text = text.replace(new RegExp(esc(up.origin).replace(/\//g, "\\\\/"), "g"), mirrorOrigin.replace(/\//g, "\\/"));
  text = text.replace(new RegExp("(?<![:\\w])//" + esc(host), "g"), "//" + new URL(mirrorOrigin).host);
  return text;
}
function fixCookie(c) {
  return c.replace(/;\s*domain=[^;]*/i, "").replace(/;\s*samesite=[^;]*/i, "").replace(/;\s*secure/i, "") + "; SameSite=None; Secure";
}

export default async (req) => {
  try { return await handle(req); } catch { return note("The mirror hit a problem. Reload in a moment.", 502); }
};
async function handle(req) {
  const url = new URL(req.url);
  const mirrorOrigin = url.origin;
  const qp = (url.searchParams.get("__p") || "").toLowerCase();
  url.searchParams.delete("__p");
  const ck = /(?:^|;\s*)__mp=([0-9a-f-]{36})/i.exec(req.headers.get("cookie") || "");
  const pageId = UUID.test(qp) ? qp : (ck ? ck[1].toLowerCase() : "");
  let up;
  try { up = new URL(process.env.UPSTREAM || await upstreamFromTricks(pageId)); } catch { return note("The mirror is not set up yet. Open Tricks Stream, go to Embed pages, paste your website address and tick Use the mirror.", 503); }
  if (up.protocol !== "https:" || up.host === url.host) return note("The UPSTREAM setting must be your own https website address.", 503);
  if (url.pathname === "/__lockdown.js") return new Response(lockdown, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=300" } });

  const headers = new Headers();
  req.headers.forEach((v, k) => { if (!DROP_REQ.has(k.toLowerCase()) && !/^x-nf-|^netlify|^cf-/i.test(k)) headers.set(k, v); });
  headers.set("accept-encoding", "identity");
  headers.set("origin", up.origin);
  headers.set("referer", up.origin + "/");
  const hasBody = !["GET", "HEAD"].includes(req.method);
  let r;
  try {
    const startHere = url.pathname === "/" && !url.search && (up.pathname !== "/" || up.search);
    r = await fetch(up.origin + (startHere ? up.pathname + up.search : url.pathname + url.search), { method: req.method, headers, body: hasBody ? await req.arrayBuffer() : undefined, redirect: "manual" });
  } catch { return note("Could not reach your website.", 502); }

  const out = new Headers();
  r.headers.forEach((v, k) => { if (!DROP_RES.has(k.toLowerCase())) out.set(k, v); });
  if (UUID.test(qp)) out.append("set-cookie", `__mp=${qp}; Path=/; Secure; SameSite=None; Partitioned; Max-Age=86400`);
  (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach((c) => out.append("set-cookie", fixCookie(c)));
  const loc = r.headers.get("location");
  if (loc) { try { const l = new URL(loc, up.origin + url.pathname); out.set("location", l.origin === up.origin ? mirrorOrigin + l.pathname + l.search + l.hash : loc); } catch {} }
  out.set("Content-Security-Policy", `frame-ancestors ${FRAMERS}`);
  out.set("X-Robots-Tag", "noindex, nofollow");
  out.set("Referrer-Policy", "no-referrer");

  const ct = r.headers.get("content-type") || "";
  if (r.status >= 300 && r.status < 400) return new Response(null, { status: r.status, headers: out });
  if (req.method === "HEAD" || !TEXT.test(ct)) return new Response(r.body, { status: r.status, headers: out });
  let body = rewriteText(await r.text(), up, mirrorOrigin);
  if (/^text\/html/i.test(ct)) {
    body = body.replace(/<meta\b[^>]*http-equiv=["']?content-security-policy["']?[^>]*>/gi, "");
    body = stripAds(body, mirrorOrigin + url.pathname);
    const ce = cache.get(pageId || "") || {};
    const hd = ce.hide || [];
    const tag = (ce.trust ? '<script>window.__trust=1;</script>' : "") + (hd.length ? '<script>window.__hide=' + JSON.stringify(hd).replace(/</g, "\\u003c") + ';</script>' : "") + '<script src="/__lockdown.js"></script>';
    body = /<head\b[^>]*>/i.test(body) ? body.replace(/<head\b[^>]*>/i, (m) => m + tag) : tag + body;
    out.set("Cache-Control", "no-store");
  }
  return new Response(body, { status: r.status, headers: out });
}

export const config = { path: "/*" };
