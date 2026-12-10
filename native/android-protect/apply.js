// Runs after "cap add android" (see the cap:android script). Puts the protected MainActivity into the
// generated Android project and downloads the ad-server list into the app.
const fs = require('fs');
const path = require('path');
const cfg = require('../app.config.json');
const cap = require('../capacitor.config.js');

const root = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
function find(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { const r = find(p); if (r) return r; }
    else if (f.name === 'MainActivity.java') return p;
  }
  return null;
}
const FALLBACK = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'amazon-adsystem.com', 'adnxs.com', 'popads.net', 'popcash.net',
  'propellerads.com', 'propellerclick.com', 'adsterra.com', 'highperformanceformat.com', 'profitablegatecpm.com', 'effectivegatecpm.com', 'exoclick.com',
  'exosrv.com', 'juicyads.com', 'onclickads.net', 'onclkds.com', 'hilltopads.net', 'adcash.com', 'mgid.com', 'taboola.com', 'outbrain.com', 'revcontent.com',
  'a-ads.com', 'clickadu.com', 'trafficstars.com', 'tsyndicate.com', 'monetag.com', 'ad-maven.com', 'admaven.com', 'bidvertiser.com', 'adskeeper.com'];
// One fixed debug signing key, so a new APK installs over the old one instead of failing with "App not installed".
// (Debug keys are public by design; Play Store releases use your own private key in release-stores.yml.)
try {
  const os = require('os'); const ks = path.join(os.homedir(), '.android', 'debug.keystore');
  fs.mkdirSync(path.dirname(ks), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'debug.keystore'), ks);
} catch (e) { console.warn('could not set the fixed debug key', e.message); }
const LISTS = ['https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts', 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/domains/pro.mini.txt', 'https://adaway.org/hosts.txt', 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext'];

(async () => {
  const main = find(path.join(root, 'java'));
  if (!main) throw new Error('MainActivity.java not found: run "cap add android" first');
  const pkg = /^\s*package\s+([\w.]+)\s*;/m.exec(fs.readFileSync(main, 'utf8'))[1];
  const url = new URL(cfg.url);
  const extra = ((cap.server && cap.server.allowNavigation) || []).filter(h => h !== url.host).map(h => h.replace(/^\*\./, ''))
    .concat(cfg.trustedFrames || ['tricks-stream.netlify.app']);
  const tpl = fs.readFileSync(path.join(__dirname, 'MainActivity.java.tpl'), 'utf8')
    .replace('__PACKAGE__', pkg).replace('__ORIGIN__', url.origin).replace('__HOST__', url.host.toLowerCase())
    .replace('__ALLOWED__', extra.map(h => JSON.stringify(h.toLowerCase())).join(', '))
    .replace('__ADBLOCK__', cfg.adblock === false ? 'false' : 'true');
  fs.writeFileSync(main, tpl);
  const gradle = path.join(__dirname, '..', 'android', 'app', 'build.gradle');
  let g = fs.readFileSync(gradle, 'utf8');
  if (!/androidx\.webkit:webkit/.test(g)) { g = g.replace(/dependencies\s*\{/, m => m + '\n    implementation "androidx.webkit:webkit:1.14.0"'); fs.writeFileSync(gradle, g); }

  const hosts = new Set(FALLBACK);
  for (const l of LISTS) {
    try {
      const res = await fetch(l); if (!res.ok) throw new Error('HTTP ' + res.status);
      const t = await res.text(); const before = hosts.size;
      for (let line of t.split('\n')) {
        line = line.replace(/#.*/, '').trim(); if (!line) continue;
        const parts = line.split(/\s+/); const h = (parts.length > 1 ? parts[1] : parts[0]).toLowerCase();
        if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) && h !== 'localhost') hosts.add(h);
      }
      console.log('ad list', l, '+' + (hosts.size - before));
    } catch (e) { console.warn('could not download', l, e.message); }
  }
  [url.host].concat(extra).forEach(h => hosts.delete(h));
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'adhosts.txt'), [...hosts].join('\n'));
  console.log(`Protection added to ${main} (${hosts.size} ad servers blocked)`);
})().catch(e => { console.error(e); process.exit(1); });
