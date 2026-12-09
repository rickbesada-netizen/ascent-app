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
const log = (...a) => { if (!app.isPackaged) console.log('[protect]', ...a); };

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
  await startAdblock();   // before the first page loads, so the first page is protected too
  create();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) create(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
