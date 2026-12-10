// tricks-stream backend: director-only uploads, private storage, signed playback.
//  /api/*     -> used by the upload page and the Ascent vault picker (needs a staff login)
//  /videos/*  -> plays a video only with a valid, unexpired link made by Ascent Academy
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { embedPage } from "./embedui.mjs";

const SUPABASE_URL = "https://imizhitnfetrbugmsqwm.supabase.co";
const SUPABASE_KEY = "sb_publishable_WRR2RnDU3RMgGPgLK8ZqcA_SZEjuZ48";
const ASCENT = "https://selfdevelopmentschool.netlify.app";   // the only site allowed to show the videos
const CHUNK = 4 * 1024 * 1024;                                 // upload piece size and playback piece size
const UUID = /^[0-9a-f-]{36}$/;
const MIRROR = "https://ascent-mirror-sds.netlify.app";   // the mirror site that shows your own website with the protection added

let storeOverride = null;
const store = () => storeOverride || getStore({ name: "tricks-videos", consistency: "strong" });

function cors(req) {
  const o = req.headers.get("origin") || "";
  const ok = o === ASCENT || o === new URL(req.url).origin;
  return ok ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Max-Age": "600", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Vary": "Origin" } : {};
}
const json = (req, data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
const locked = (status = 403) => new Response("Locked", { status, headers: { "Cache-Control": "no-store" } });

async function isStaff(req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer .{20,}$/.test(auth)) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_staff`, { method: "POST", headers: { apikey: SUPABASE_KEY, Authorization: auth, "Content-Type": "application/json" }, body: "{}" });
    return r.ok && (await r.json()) === true;
  } catch { return false; }
}

function extFor(meta) { const m = /\.(mp4|webm|mov|m4v)$/i.exec(meta.name || ""); return m ? m[0].toLowerCase() : ".mp4"; }


/* ---------- Connections: API keys for websites that gave you permission, stored privately here ---------- */
let cfgOverride = null;
const cfgStore = () => cfgOverride || getStore({ name: "tricks-config", consistency: "strong" });
const cKey = () => crypto.createHash("sha256").update("conn|" + (process.env.REWARD_SECRET || "")).digest();
function seal(text) { if (!text) return ""; const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", cKey(), iv); const ct = Buffer.concat([c.update(String(text), "utf8"), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64"); }
function unseal(b64) { if (!b64) return ""; try { const b = Buffer.from(b64, "base64"), d = crypto.createDecipheriv("aes-256-gcm", cKey(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"); } catch { return ""; } }
const privHost = (h) => !h || !h.includes(".") || /^[\d.:\[\]]+$/.test(h) || /(^|\.)(localhost|local|internal|lan)$/i.test(h);
const last4 = (t) => (t ? "…" + String(t).slice(-4) : "");
const clip = (v, n = 200) => String(v == null ? "" : v).trim().slice(0, n);
async function loadConns() { return (await cfgStore().get("connections", { type: "json" })) || []; }
const publicConn = (c) => ({ id: c.id, name: c.name, baseUrl: c.baseUrl, hasToken: !!c.token, tokenLast4: last4(unseal(c.token)), hasKey: !!c.key, keyLast4: last4(unseal(c.key)),
  tokenMode: c.tokenMode, tokenName: c.tokenName, keyMode: c.keyMode, keyName: c.keyName, searchPath: c.searchPath, minePath: c.minePath, resultsPath: c.resultsPath,
  idField: c.idField, titleField: c.titleField, thumbField: c.thumbField, byField: c.byField, urlField: c.urlField, urlTemplate: c.urlTemplate });
const pick = (obj, path) => { if (!path) return obj; if (obj && Object.prototype.hasOwnProperty.call(obj, path)) return obj[path]; return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj); };
async function connections(req, path, url) {
  const st = cfgStore();
  if (path === "/api/connections" && req.method === "GET") return json(req, (await loadConns()).map(publicConn));
  if (path === "/api/connections" && req.method === "POST") {
    const b = await req.json().catch(() => null); if (!b) return json(req, { error: "Bad request" }, 400);
    let base; try { base = new URL(clip(b.baseUrl, 300)); } catch { return json(req, { error: "The website address must start with https://" }, 400); }
    if (base.protocol !== "https:" || privHost(base.hostname)) return json(req, { error: "Use the website's API address, starting with https://" }, 400);
    const list = await loadConns(); const old = list.find((c) => c.id === b.id);
    const mode = (v, ok, d) => (ok.includes(v) ? v : d);
    const c = { id: old ? old.id : crypto.randomUUID(), name: clip(b.name, 60) || base.hostname, baseUrl: base.origin,
      token: clip(b.token, 4000) ? seal(clip(b.token, 4000)) : (old ? old.token : ""), key: clip(b.apiKey, 4000) ? seal(clip(b.apiKey, 4000)) : (old ? old.key : ""),
      tokenMode: mode(b.tokenMode, ["bearer", "header", "query", "none"], "bearer"), tokenName: clip(b.tokenName, 60), keyMode: mode(b.keyMode, ["header", "query", "none"], "none"), keyName: clip(b.keyName, 60),
      searchPath: clip(b.searchPath, 400), minePath: clip(b.minePath, 400), resultsPath: clip(b.resultsPath, 80), idField: clip(b.idField, 80), titleField: clip(b.titleField, 80) || "title",
      thumbField: clip(b.thumbField, 80), byField: clip(b.byField, 80), urlField: clip(b.urlField, 80), urlTemplate: clip(b.urlTemplate, 400) };
    if (c.searchPath && !c.searchPath.startsWith("/")) return json(req, { error: "The search path must start with /" }, 400);
    if (c.minePath && !c.minePath.startsWith("/")) return json(req, { error: "The my-videos path must start with /" }, 400);
    await st.setJSON("connections", old ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c].slice(0, 30));
    return json(req, publicConn(c));
  }
  if (path === "/api/connections" && req.method === "DELETE") {
    const id = url.searchParams.get("id") || ""; await st.setJSON("connections", (await loadConns()).filter((c) => c.id !== id)); return json(req, { ok: true });
  }
  if (path === "/api/connections/search" && req.method === "GET") {
    const c = (await loadConns()).find((x) => x.id === url.searchParams.get("id")); if (!c) return json(req, { error: "Connection not found" }, 404);
    const mine = url.searchParams.get("scope") === "mine"; const tpl = mine ? c.minePath : c.searchPath;
    if (!tpl) return json(req, { error: mine ? "No 'my videos' path is set for this connection" : "No search path is set for this connection" }, 400);
    const q = clip(url.searchParams.get("q"), 100), page = Math.min(50, Math.max(1, Number(url.searchParams.get("page")) || 1));
    const target = new URL(tpl.replace(/\{q\}/g, encodeURIComponent(q)).replace(/\{page\}/g, String(page)), c.baseUrl + "/");
    if (target.origin !== c.baseUrl) return json(req, { error: "The path must stay on the same website" }, 400);
    const headers = { accept: "application/json" }, token = unseal(c.token), key = unseal(c.key);
    if (token && c.tokenMode === "bearer") headers.Authorization = `Bearer ${token}`; if (token && c.tokenMode === "header" && c.tokenName) headers[c.tokenName] = token; if (token && c.tokenMode === "query" && c.tokenName) target.searchParams.set(c.tokenName, token);
    if (key && c.keyMode === "header" && c.keyName) headers[c.keyName] = key; if (key && c.keyMode === "query" && c.keyName) target.searchParams.set(c.keyName, key);
    let r; try { r = await fetch(target, { headers, redirect: "error" }); } catch { return json(req, { error: "Could not reach that website" }, 502); }
    const j = await r.json().catch(() => null);
    if (!r.ok || j == null) return json(req, { error: `${c.name} said ${r.status}${j && (j.message || (j.error && (j.error.message || j.error))) ? ": " + clip(j.message || j.error.message || j.error, 160) : ""}` }, 502);
    const arr = pick(j, c.resultsPath); const items = Array.isArray(arr) ? arr : [];
    const list = items.slice(0, 50).map((it) => {
      const id = c.idField ? pick(it, c.idField) : "", title = pick(it, c.titleField || "title"), thumb = c.thumbField ? pick(it, c.thumbField) : "", by = c.byField ? pick(it, c.byField) : "";
      let u = c.urlField ? pick(it, c.urlField) : c.urlTemplate.replace(/\{id\}/g, String(id));
      u = String(u || "").trim(); if (u.startsWith("//")) u = "https:" + u;
      return /^https:\/\/[^\s"'<>]+$/i.test(u) ? { id: String(id || ""), title: clip(title || "Video", 200), thumb: /^https:\/\//i.test(String(thumb || "")) ? String(thumb) : "", by: clip(by, 80), url: u } : null;
    }).filter(Boolean);
    return json(req, { list });
  }
  return null;
}

async function api(req, path) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (!(await isStaff(req))) return json(req, { error: "Only the director can use this" }, 401);
  const st = store();
  const url = new URL(req.url);
  if (path.startsWith("/api/connections")) { const rr = await connections(req, path, url); if (rr) return rr; }

  if (path === "/api/list" && req.method === "GET") {
    const { blobs } = await st.list({ prefix: "meta/" });
    const metas = (await Promise.all(blobs.map(b => st.get(b.key, { type: "json" })))).filter(Boolean);
    metas.sort((a, b) => (b.created || "").localeCompare(a.created || ""));
    return json(req, metas.map(m => m.kind === "link" ? m : m.kind === "page" ? ({ ...m, target: m.url, url: `${url.origin}/embed/${m.id}` }) : ({ ...m, path: `/videos/${m.id}${extFor(m)}`, url: `${url.origin}/videos/${m.id}${extFor(m)}` })));
  }
  if (path === "/api/chunk" && req.method === "POST") {
    const id = url.searchParams.get("id") || "", n = Number(url.searchParams.get("n"));
    if (!UUID.test(id) || !Number.isInteger(n) || n < 0 || n > 5000) return json(req, { error: "Bad request" }, 400);
    const body = await req.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > CHUNK + 1024) return json(req, { error: "Bad chunk size" }, 400);
    await st.set(`data/${id}/${n}`, body);
    return json(req, { ok: true });
  }
  if (path === "/api/dailymotion" && req.method === "GET") {
    // Search Dailymotion (or list your own channel) with the keys you put in Netlify. Only links come back, nothing is copied.
    const key = process.env.DM_API_KEY, token = process.env.DM_TOKEN;
    if (!key && !token) return json(req, { error: "Add DM_TOKEN (and DM_API_KEY) in this site's Netlify settings first" }, 400);
    const q = (url.searchParams.get("q") || "").slice(0, 100).trim();
    const page = Math.min(50, Math.max(1, Number(url.searchParams.get("page")) || 1));
    const mine = url.searchParams.get("scope") === "mine";
    const p = new URLSearchParams({ fields: "id,title,thumbnail_360_url,duration,owner.screenname", limit: "24", page: String(page) });
    if (q && !mine) p.set("search", q);
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    let r;
    try { r = await fetch(`https://api.dailymotion.com/${mine ? "me/videos" : "videos"}?${p}`, { headers }); } catch { return json(req, { error: "Could not reach Dailymotion" }, 502); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json(req, { error: (j.error && (j.error.message || j.error)) || `Dailymotion said ${r.status}` }, 502);
    const list = (j.list || []).map(v => ({ id: v.id, title: v.title, thumb: v.thumbnail_360_url, seconds: v.duration, by: v["owner.screenname"] || "", url: `https://www.dailymotion.com/embed/video/${v.id}` }));
    return json(req, { list, more: !!j.has_more });
  }
  if (path === "/api/link" && req.method === "POST") {
    const b = await req.json().catch(() => null);
    const items = b && Array.isArray(b.items) ? b.items.slice(0, 100) : [];
    const made = [];
    for (const it of items) {
      const u = String(it && it.url || "").trim();
      if (!/^https:\/\/[^\s"'<>]+$/i.test(u) || u.length > 2000) continue;
      const meta = { id: crypto.randomUUID(), kind: "link", title: String(it.title || "Link").slice(0, 200), url: u, source: String(it.source || "Link").slice(0, 40), created: new Date().toISOString() };
      await st.setJSON(`meta/${meta.id}`, meta);
      made.push(meta);
    }
    if (!made.length) return json(req, { error: "No valid https links found" }, 400);
    return json(req, { added: made.length });
  }
  if (path === "/api/page" && req.method === "POST") {
    const b = await req.json().catch(() => null);
    const u = String(b && b.url || "").trim();
    let host = ""; try { host = new URL(u).hostname; } catch {}
    if (!/^https:\/\/[^\s"'<>]+$/i.test(u) || u.length > 2000) return json(req, { error: "Enter a web address that starts with https://" }, 400);
    if (badHost(host)) return json(req, { error: "That site can't be used here. Only websites you own work (not YouTube, Vimeo and similar)." }, 400);
    let id = b.id && UUID.test(b.id) ? b.id.toLowerCase() : "", old = null;
    if (id) { old = await st.get(`meta/${id}`, { type: "json" }); if (!old || old.kind !== "page") return json(req, { error: "Page not found" }, 404); }
    else id = crypto.randomUUID();
    const meta = { id, kind: "page", title: String(b.title || host).slice(0, 200), url: u, cfg: cleanCfg(b.cfg), source: "Page", created: old ? old.created : new Date().toISOString() };
    if (meta.cfg.sq) { try { if (new URL(meta.cfg.sq.split('{q}').join('x')).host !== new URL(u).host) meta.cfg.sq = ''; } catch { meta.cfg.sq = ''; } }
    await st.setJSON(`meta/${id}`, meta);
    if (meta.cfg.mirror) { const mu = new URL(u); mu.hash = ""; const rec = { upstream: mu.pathname === "/" && !mu.search ? mu.origin : mu.href, hide: meta.cfg.hide || [], trust: !!meta.cfg.nosb }; await cfgStore().setJSON("mirror", rec); await cfgStore().setJSON("mirror:" + id, rec); }
    return json(req, { ...meta, target: u, url: `${url.origin}/embed/${id}` });
  }
  if (path === "/api/page/preview" && req.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!UUID.test(id) || !process.env.REWARD_SECRET) return json(req, { error: "Bad request" }, 400);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return json(req, { url: `${url.origin}/embed/${id}?pv=1&exp=${exp}&sig=${hmac(`embedp|${id}|${exp}`)}` });
  }
  if (path === "/api/finish" && req.method === "POST") {
    const b = await req.json().catch(() => null);
    if (!b || !UUID.test(b.id || "") || !(b.size > 0) || !(b.chunks > 0)) return json(req, { error: "Bad request" }, 400);
    const { blobs } = await st.list({ prefix: `data/${b.id}/` });
    if (blobs.length !== b.chunks) return json(req, { error: `Upload incomplete: ${blobs.length} of ${b.chunks} pieces arrived` }, 409);
    const meta = { id: b.id, title: String(b.title || b.name || "Video").slice(0, 200), name: String(b.name || "video.mp4").slice(0, 200), size: b.size, type: /^video\//.test(b.type || "") ? b.type : "video/mp4", chunks: b.chunks, created: new Date().toISOString() };
    await st.setJSON(`meta/${b.id}`, meta);
    return json(req, { ...meta, path: `/videos/${meta.id}${extFor(meta)}`, url: `${url.origin}/videos/${meta.id}${extFor(meta)}` });
  }
  if (path === "/api/delete" && req.method === "POST") {
    const b = await req.json().catch(() => null);
    if (!b || !UUID.test(b.id || "")) return json(req, { error: "Bad request" }, 400);
    const { blobs } = await st.list({ prefix: `data/${b.id}/` });
    await Promise.all(blobs.map(x => st.delete(x.key)));
    await st.delete(`meta/${b.id}`);
    return json(req, { ok: true });
  }
  return json(req, { error: "Not found" }, 404);
}

const hmac = (t) => crypto.createHmac("sha256", process.env.REWARD_SECRET || "").update(t).digest("hex");
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function cleanCfg(c) {
  c = c || {}; const n = (v, mx) => Math.max(0, Math.min(mx, Math.round(+v) || 0)), p = (v) => Math.max(0, Math.min(100, Math.round((+v || 0) * 10) / 10));
  return { t: n(c.t, 1500), b: n(c.b, 400), l: n(c.l, 1500), r: n(c.r, 1500), m: (Array.isArray(c.m) ? c.m : []).slice(0, 40).map(x => ({ x: p(x.x), y: p(x.y), w: p(x.w), h: p(x.h), s: x.s ? 1 : 0 })), lock: !!c.lock, block: !!c.block, kb: !!c.kb, z: c.z !== false && c.z !== 0, direct: !!c.direct, mirror: !!c.mirror, nosb: !!c.nosb, sq: (typeof c.sq === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(c.sq.trim()) && c.sq.includes('{q}') && c.sq.length <= 500) ? c.sq.trim() : '', hide: (Array.isArray(c.hide) ? c.hide : []).map(x => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 10) };
}

/* /embed/{id}: the protected page Ascent shows. Needs an Ascent-made link (same scheme as videos) or a director preview link. */
async function embed(req, url) {
  const m = /^\/embed\/([0-9a-f-]{36})$/i.exec(url.pathname);
  if (!m || !process.env.REWARD_SECRET) return locked(404);
  const id = m[1].toLowerCase(), exp = Number(url.searchParams.get("exp")), sig = url.searchParams.get("sig") || "";
  const preview = url.searchParams.get("pv") === "1";
  if (preview) { if (!(exp > Date.now() / 1000) || !safeEq(hmac(`embedp|${id}|${exp}`), sig)) return locked(); }
  else if (!validToken(url)) return locked();
  const meta = await store().get(`meta/${id}`, { type: "json" });
  if (!meta || meta.kind !== "page") return locked(404);
  const rexp = Math.min(exp, Math.floor(Date.now() / 1000) + 4 * 3600);
  const mirrorUrl = (() => { try { const t = new URL(meta.url); return MIRROR + t.pathname + (t.search ? t.search + "&" : "?") + "__p=" + meta.id + t.hash; } catch { return meta.url; } })();
  const src = meta.cfg && meta.cfg.mirror ? mirrorUrl : meta.cfg && meta.cfg.direct ? meta.url : `${url.origin}/relay?pid=${id}&exp=${rexp}&sig=${hmac(`relayp|${id}|${rexp}`)}`;
  let sqsrc = "";
  if (meta.cfg && meta.cfg.sq) { try { const t = new URL(meta.cfg.sq.split("{q}").join("QQQ")); const base = meta.cfg.mirror ? MIRROR + t.pathname + (t.search ? t.search + "&" : "?") + "__p=" + meta.id + t.hash : meta.cfg.direct ? t.href : ""; sqsrc = base.split("QQQ").join("{q}"); } catch {} }
  return new Response(embedPage({ ...(meta.cfg || {}), sqsrc, mode: meta.cfg && meta.cfg.mirror ? "mirror" : meta.cfg && meta.cfg.direct ? "direct" : "relay" }, src, preview && url.searchParams.get("edit") === "1", meta.title), { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": `frame-ancestors 'self' ${ASCENT}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
}

function validToken(url) {
  const secret = process.env.REWARD_SECRET;
  if (!secret) return false;
  const p = url.searchParams, u = p.get("u") || "", v = p.get("v") || "", exp = p.get("exp") || "", sig = p.get("sig") || "";
  if (!UUID.test(u) || !UUID.test(v) || !/^\d+$/.test(exp) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (Number(exp) < Date.now() / 1000) return false;
  const k = (url.pathname + url.search).replace(/[?&]u=[^&]*&v=[^&]*&exp=[^&]*&sig=[^&]*$/, "");
  const calc = crypto.createHmac("sha256", secret).update(`${u}|${v}|${exp}|${k}`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(sig));
}

async function play(req, url) {
  if (!validToken(url)) return locked();
  const m = /^\/videos\/([0-9a-f-]{36})(\.[a-z0-9]+)?$/i.exec(url.pathname);
  if (!m) return new Response("Not found", { status: 404 });
  const st = store();
  const meta = await st.get(`meta/${m[1].toLowerCase()}`, { type: "json" });
  if (!meta || meta.kind === "link") return new Response("Not found", { status: 404 });
  const size = meta.size;
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "bytes=0-");
  let start = r && r[1] !== "" ? Number(r[1]) : 0;
  let end = r && r[2] !== "" ? Number(r[2]) : size - 1;
  if (r && r[1] === "" && r[2] !== "") { start = Math.max(0, size - Number(r[2])); end = size - 1; }
  if (start >= size || start > end) return new Response("Range not satisfiable", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  end = Math.min(end, size - 1, start + CHUNK - 1);              // answer in pieces of at most 4 MB; the player asks again for the rest
  const parts = [];
  for (let n = Math.floor(start / CHUNK); n <= Math.floor(end / CHUNK); n++) {
    const buf = await st.get(`data/${meta.id}/${n}`, { type: "arrayBuffer" });
    if (!buf) return new Response("Missing piece", { status: 500 });
    const from = Math.max(start, n * CHUNK) - n * CHUNK, to = Math.min(end, n * CHUNK + CHUNK - 1) - n * CHUNK;
    parts.push(Buffer.from(buf, from, to - from + 1));
  }
  const body = Buffer.concat(parts);
  return new Response(body, { status: 206, headers: {
    "Content-Type": meta.type, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(body.length), "Accept-Ranges": "bytes",
    "Content-Security-Policy": `frame-ancestors ${ASCENT}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
}


/* ---------- protected relay: shows YOUR OWN website inside Ascent with right-click / new-tab blocked ----------
   Ascent gives out a signed ticket only for websites on the director's "My websites" list. */
const RELAY_SCRIPT = `(function(){var fk=function(){var w={closed:false,opener:window,close:function(){w.closed=true;},focus:function(){},blur:function(){},postMessage:function(){},document:{write:function(){},writeln:function(){},open:function(){},close:function(){}},location:{href:"about:blank",assign:function(){},replace:function(){}}};w.window=w;w.self=w;return w;};try{window.open=function(){return fk();};}catch(x){}
var stop=function(e){e.preventDefault();e.stopPropagation();return false;};
["contextmenu","dragstart"].forEach(function(t){document.addEventListener(t,stop,true);});
document.addEventListener("auxclick",stop,true);
function nav(u){var R=window.__R;location.href=R.o+"/relay?pid="+R.pid+"&exp="+R.exp+"&sig="+R.sig+"&p="+encodeURIComponent(u.pathname+u.search);}
function go(a,e){var R=window.__R,h=a.getAttribute("data-h");if(!R||h===null)return false;
try{var u=new URL(h);if(u.host!==R.host||u.protocol!=="https:"){e.preventDefault();return true;}
if(u.pathname+u.search===location_p){if(u.hash.length>1){var id=decodeURIComponent(u.hash.slice(1)),t=document.getElementById(id)||document.getElementsByName(id)[0];if(t)t.scrollIntoView();}return true;}
e.preventDefault();nav(u);}catch(x){}return true;}
document.addEventListener("submit",function(e){var R=window.__R,f=e.target;if(!R||!f||f.tagName!=="FORM"||(f.method||"get").toLowerCase()!=="get")return;
try{var u=new URL(f.getAttribute("action")||location_p||"/",document.baseURI);if(u.host!==R.host){e.preventDefault();return;}
var q=new URLSearchParams();new FormData(f).forEach(function(v,k){if(typeof v==="string")q.append(k,v);});u.search=q.toString();e.preventDefault();nav(u);}catch(x){}},false);
function rep(m){try{parent.postMessage({t:"aa-err",m:String(m).slice(0,300)},location.origin);}catch(x){}}
if(window.__R){window.addEventListener("error",function(e){rep((e.message||"error")+(e.filename?" @ "+e.filename.split("/").slice(-2).join("/")+":"+e.lineno:""));});
window.addEventListener("unhandledrejection",function(e){rep("promise: "+(e.reason&&e.reason.message||e.reason));});
var ce=console.error;console.error=function(){try{rep("console: "+[].slice.call(arguments).join(" "));}catch(x){}return ce.apply(console,arguments);};}
var location_p=window.__R?window.__R.p:"";
function strip(){if(!window.__R)return;var l=document.querySelectorAll("a[href]");for(var i=0;i<l.length;i++){var a=l[i],h=a.getAttribute("href");if(h===null)continue;var abs=a.href;a.setAttribute("data-h",abs);a.removeAttribute("href");a.setAttribute("tabindex","0");a.setAttribute("role","link");}}
if(window.__R){strip();document.addEventListener("DOMContentLoaded",strip);window.addEventListener("load",strip);new MutationObserver(strip).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["href"]});}
document.addEventListener("keydown",function(e){if(e.key!=="Enter")return;var a=e.target.closest&&e.target.closest("a");if(a)go(a,e);},true);
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a");if(!a)return;
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return stop(e);
if(go(a,e))return;
var h=a.getAttribute("href")||"";
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.target==="_blank")return stop(e);
if(h.charAt(0)==="#"){e.preventDefault();var id=decodeURIComponent(h.slice(1));var t=id&&(document.getElementById(id)||document.getElementsByName(id)[0]);if(t)t.scrollIntoView();else if(!id)window.scrollTo(0,0);}
},true);
var s=document.createElement("style");s.textContent="*{-webkit-touch-callout:none}a,img{-webkit-user-drag:none}";document.head.appendChild(s);
})();
(function(){if(window.__ascCtl)return;window.__ascCtl=1;function med(){return [].slice.call(document.querySelectorAll('video,audio'));}window.addEventListener('message',function(e){var d=e.data;if(!d||typeof d!=='object'||!d.__ascentCtl)return;var c=d.__ascentCtl;med().forEach(function(m){try{if(c==='toggle'){if(m.paused)m.play();else m.pause();}else if(c==='play')m.play();else if(c==='pause')m.pause();else if(c==='up'){m.muted=false;m.volume=Math.min(1,Math.round((m.volume+0.1)*10)/10);}else if(c==='down'){m.volume=Math.max(0,Math.round((m.volume-0.1)*10)/10);}else if(c==='mute'){m.muted=!m.muted;}}catch(x){}});[].slice.call(document.querySelectorAll('iframe')).forEach(function(f){try{f.contentWindow.postMessage(d,'*');}catch(x){}});});})();`;

// Known ad / pop-under networks. Their <script> and <iframe> tags are taken out of the page before it is shown.
const AD_HOSTS = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.[a-z.]+|amazon-adsystem\.com|adnxs\.com|popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|adsterra\.com|adsterratools\.com|highperformanceformat\.com|profitablegatecpm\.com|effectivegatecpm\.com|exoclick\.com|exosrv\.com|juicyads\.com|onclickads\.net|onclkds\.com|hilltopads\.net|adcash\.com|mgid\.com|taboola\.com|outbrain\.com|revcontent\.com|a-ads\.com|clickadu\.com|trafficstars\.com|tsyndicate\.com|monetag\.com|ad-maven\.com|admaven\.com|bidvertiser\.com|clickaine\.com|pushground\.com|richads\.com|galaksion\.com|adskeeper\.com|zeroredirect\d*\.com|dolohen\.com|acint\.net)$/i;
export function stripAds(html, base) {
  const bad = (src) => { try { return AD_HOSTS.test(new URL(src.replace(/&amp;/g, "&"), base).hostname); } catch { return false; } };
  html = html.replace(/<script\b[^>]*\bsrc=(["']?)([^"'\s>]+)\1[^>]*>\s*<\/script>/gi, (m, q, src) => (bad(src) ? "" : m));
  html = html.replace(/<iframe\b[^>]*\bsrc=(["']?)([^"'\s>]+)\1[^>]*>[\s\S]*?<\/iframe>/gi, (m, q, src) => (bad(src) ? "" : m));
  return html;
}

function relaySig(u, exp) { return crypto.createHmac("sha256", process.env.REWARD_SECRET || "").update(`relay|${u}|${exp}`).digest("hex"); }
function relayLink(origin, u, exp) { return `${origin}/relay?u=${encodeURIComponent(u)}&exp=${exp}&sig=${relaySig(u, exp)}`; }
function badHost(h) { return !h || /(^|\.)(youtube\.com|youtu\.be|googlevideo\.com|google\.com|netflix\.com|disneyplus\.com|hulu\.com|primevideo\.com|amazon\.com|vimeo\.com|facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com|spotify\.com|twitch\.tv|reddit\.com|wikipedia\.org)$/i.test(h) || !h.includes(".") || /^[\d.:\[\]]+$/.test(h) || /(^|\.)(localhost|local|internal|lan)$/i.test(h); }
function relayTransform(html, base, origin, exp, hide) {
  const host = new URL(base).host;
  html = html.replace(/<meta\b[^>]*http-equiv=["']?content-security-policy["']?[^>]*>/gi, "");
  html = stripAds(html, base);
  const esc = (x) => x.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  if (!hide) html = html.replace(/<a\b[^>]*>/gi, (tag) => tag.replace(/\bhref=(["'])(.*?)\1/i, (m, q, h) => {
    if (!h || h.startsWith("#")) return m;
    try {
      const abs = new URL(h.replace(/&amp;/g, "&"), base);
      if (abs.protocol !== "https:" || abs.host !== host) return m;
      const hash = abs.hash; abs.hash = "";
      return `href=${q}${relayLink(origin, abs.href, exp).replace(/&/g, "&amp;")}${hash}${q}`;
    } catch { return m; }
  }));
  const head = `<meta charset="utf-8"><base href="${base.replace(/"/g, "&quot;")}">` + (hide ? `<style>:where(a[data-h]){color:LinkText;text-decoration:underline;cursor:pointer}</style><script>window.__R=${JSON.stringify(hide).replace(/</g, "\\u003c")}</script>` : "");
  html = /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (m) => m + head) : head + html;
  const tail = `<script>${RELAY_SCRIPT}</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tail + "</body>") : html + tail;
}
async function relay(req, url) {
  let u = url.searchParams.get("u") || "";
  const pid = (url.searchParams.get("pid") || "").toLowerCase(), exp = Number(url.searchParams.get("exp")), sig = url.searchParams.get("sig") || "";
  if (!process.env.REWARD_SECRET || !(exp > Date.now() / 1000) || !/^[0-9a-f]{64}$/.test(sig)) return locked();
  if (pid) {   // a saved Embed page: the real address is looked up here and never leaves the server
    if (!UUID.test(pid) || !safeEq(hmac(`relayp|${pid}|${exp}`), sig)) return locked();
    const meta = await store().get(`meta/${pid}`, { type: "json" });
    if (!meta || meta.kind !== "page") return locked(404);
    u = meta.url;
    const p = url.searchParams.get("p");
    if (p) { try { const t = new URL(p, u); if (t.host === new URL(u).host && t.protocol === "https:") u = t.href; } catch {} }
  } else {
    if (!u || !safeEq(relaySig(u, exp), sig)) return locked();
  }
  let target; try { target = new URL(u); } catch { return locked(); }
  if (target.protocol !== "https:" || badHost(target.hostname)) return locked();
  let r;
  try { r = await fetch(target, { redirect: "follow", headers: { "user-agent": req.headers.get("user-agent") || "Mozilla/5.0", accept: "text/html,application/xhtml+xml,*/*;q=0.8", "accept-language": req.headers.get("accept-language") || "en" } }); }
  catch { return new Response("Could not reach that website", { status: 502, headers: { "Cache-Control": "no-store" } }); }
  const hdr = { "Content-Security-Policy": `frame-ancestors 'self' ${ASCENT}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
  const ct = r.headers.get("content-type") || "";
  if (!/text\/html|application\/xhtml/i.test(ct)) return new Response(r.body, { status: r.status, headers: { ...hdr, "Content-Type": ct || "application/octet-stream" } });
  let html = await r.text();
  if (html.length > 4_000_000) return new Response("Page too large", { status: 413 });
  return new Response(relayTransform(html, r.url || u, new URL(req.url).origin, exp, pid ? { pid, exp, sig, o: new URL(req.url).origin, host: new URL(u).host, p: new URL(u).pathname + new URL(u).search } : false), { status: r.status, headers: { ...hdr, "Content-Type": "text/html; charset=utf-8" } });
}

export default async (req) => {
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/")) return api(req, url.pathname);
  if (url.pathname.startsWith("/videos/")) return play(req, url);
  if (url.pathname === "/relay") return relay(req, url);
  if (url.pathname === "/mirror-config") { const pid = (url.searchParams.get("id") || "").toLowerCase(); let c = UUID.test(pid) ? await cfgStore().get("mirror:" + pid, { type: "json" }) : null; if (!c) c = await cfgStore().get("mirror", { type: "json" }); return new Response(JSON.stringify({ upstream: c && c.upstream || "", hide: c && Array.isArray(c.hide) ? c.hide : [], trust: !!(c && c.trust) }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
  if (url.pathname.startsWith("/embed/")) return embed(req, url);
  return new Response("Not found", { status: 404 });
};

export const config = { path: ["/api/*", "/videos/*", "/relay", "/embed/*", "/mirror-config"] };
export const __test = { embed, relay, cleanCfg, relayTransform, relayLink, badHost, setCfgStore: (x) => { cfgOverride = x; }, setStore: (x) => { storeOverride = x; } };
