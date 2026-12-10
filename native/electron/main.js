// Self-Development School desktop app (Windows + macOS). Opens the live site in its own window,
// so every update you publish appears here automatically with no new installer.
//
// Protection built into the app (works even for pages you mark "Trust this page" in Tricks Stream):
//  - Ad blocker: ads and trackers are blocked in every frame, including video players from other sites.
//  - Pop-ups: only links the app itself opens (your lesson links, files) open in the normal browser.
//    Pop-ups and new tabs started by an embedded page or player are silently blocked.
//  - Redirects: an embedded page or player cannot send the whole app window to another site.
const { app, BrowserWindow, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const cfg = require('../app.config.json');

if (!app.requestSingleInstanceLock()) { app.quit(); }
let win = null;
const origin = new URL(cfg.url).origin;
const originOf = u => { try { return new URL(u).origin; } catch (e) { return ''; } };
const same = u => originOf(u) === origin;
const isWeb = u => /^https?:\/\//i.test(u || '');
const log = (...a) => { if (!app.isPackaged || process.env.ASCENT_PROTECT_LOG) console.log('[protect]', ...a); };
// Sites an embedded frame may always move to: your site, its login/storage, and your own Tricks Stream / mirror.
const TRUSTED = [new URL(cfg.url).host, 'supabase.co'].concat(cfg.trustedFrames || ['tricks-stream.netlify.app']);
const hostOf = u => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } };
const siteOf = h => { const p = h.split('.'); if (p.length <= 2) return h; const t = p.slice(-2).join('.'); return (p[p.length - 2].length <= 3 && p[p.length - 1].length === 2) ? p.slice(-3).join('.') : t; };
const trusted = h => TRUSTED.some(t => h === t || h.endsWith('.' + t));

// ---------- ad blocker ----------
async function startAdblock() {
  if (cfg.adblock === false) return;
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const cache = path.join(app.getPath('userData'), 'adblock-engine.bin');
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile
    });
    blocker.enableBlockingInSession(session.defaultSession);
    log('ad blocker on');
  } catch (e) {
    log('ad blocker could not start, carrying on without it:', e && e.message);
  }
}

function create() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 420, minHeight: 600,
    backgroundColor: '#FFFFFF', title: cfg.name,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false);
  win.loadURL(cfg.url);

  // Pop-ups / new tabs.
  // The app's own links send your site as the referrer; anything started inside an embedded page or
  // player comes from another site (or sends no referrer at all), so it is blocked.
  win.webContents.setWindowOpenHandler(({ url, referrer }) => {
    if (same(url)) return { action: 'allow' };
    const from = referrer && referrer.url ? originOf(referrer.url) : '';
    if (from === origin && isWeb(url)) { shell.openExternal(url); return { action: 'deny' }; }
    log('blocked pop-up', url, 'from', from || '(unknown)');
    return { action: 'deny' };
  });

  // Whole-window navigation. If an embedded frame tries to take over the window, stop it.
  win.webContents.on('will-navigate', (e) => {
    const url = e.url;
    if (same(url) || url.startsWith('file:')) return;
    e.preventDefault();
    const by = e.initiator;
    const fromApp = !by || by === win.webContents.mainFrame || same(by.url);
    if (fromApp && isWeb(url)) shell.openExternal(url);
    else log('blocked redirect', url, 'from', by && by.url);
  });

  // Embedded frames: they may move around their own site, but not jump to a different one ("you won" ad pages),
  // and never hand off to other apps (intent://, market://, googlechrome:// ...).
  win.webContents.on('will-frame-navigate', (e) => {
    if (e.isMainFrame) return;
    const url = e.url;
    if (!isWeb(url)) { if (!/^(about|blob|data):/i.test(url)) { e.preventDefault(); log('blocked frame opening another app', url); } return; }
    const to = hostOf(url), from = e.frame ? hostOf(e.frame.url) : '';
    if (!from || trusted(to) || siteOf(to) === siteOf(from)) return;
    e.preventDefault(); log('blocked frame jumping to another site', url, 'from', from);
  });

  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'), { query: { u: cfg.url } });
  });
  win.on('closed', () => { win = null; });
}

// Any other window that somehow gets created (e.g. by a future feature) gets the same pop-up rules.
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(({ url }) => (same(url) ? { action: 'allow' } : { action: 'deny' }));
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(async () => {
  // Links to other apps (Chrome, Play Store, mail...) only open when your own site asks, never from an embedded page.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission === 'openExternal') {
      const ok = !!details.isMainFrame && same(details.requestingUrl || '');
      if (!ok) log('blocked opening another app', details.externalURL, 'from', details.requestingUrl);
      return callback(ok);
    }
    callback(true);   // everything else as before
  });
  await startAdblock();   // before the first page loads, so the first page is protected too
  create();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) create(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
