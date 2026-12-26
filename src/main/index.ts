import { app, BrowserWindow, session, shell } from 'electron';
import path from 'node:path';
import { CH } from '../shared/ipc';
import { AppLogger } from './appLogger';
import { openDatabase } from './db';
import { EventCollector } from './eventCollector';
import { EventStore } from './eventStore';
import { registerIpc } from './ipc';
import { SystemMonitor } from './monitor';
import { SettingsStore } from './settings';
import type { DatabaseSync } from 'node:sqlite';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
let win: BrowserWindow | null = null;
const debug = process.env.PCC_DEBUG === '1';
const trace = (message: string) => { if (debug) console.log(`[PC Companion] ${message}`); };

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'", // the renderer never talks to the network; AI calls go through the main process
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
].join('; ');

/** Developer smoke test (PCC_SMOKE=1): walks through every page and prints what the UI shows, then quits. */
async function runSmoke(): Promise<void> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const w = win!;
  w.webContents.on('console-message', (e) => console.log(`[renderer:${e.level}] ${e.message}`));
  await wait(14_000);
  const run = (js: string) => w.webContents.executeJavaScript(js) as Promise<string>;
  const text = () => run("document.querySelector('.main').innerText.slice(0, 1400)");
  const click = (i: number) => run(`document.querySelectorAll('.nav-item')[${i}].click()`);
  for (const [i, name] of [[0, 'OVERVIEW'], [1, 'EVENTS'], [2, 'ASSISTANT'], [3, 'FILES'], [5, 'SETTINGS']] as const) {
    await click(i); await wait(1500);
    console.log(`\n===== ${name} =====\n${await text()}`);
  }
  console.log('\nSMOKE-DONE');
  app.quit();
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 600,
    backgroundColor: '#14171c', title: 'PC Companion', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!(DEV_URL && url.startsWith(DEV_URL)) && !url.startsWith('file://')) e.preventDefault();
  });
  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.webContents.on('did-fail-load', (_e, code, description, url) => {
    console.error(`[PC Companion] Renderer load failed (${code}): ${description} (${url})`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[PC Companion] Renderer process exited: ${details.reason} (${details.exitCode})`);
  });
  win.on('closed', () => { win = null; });
  trace('Main window created.');
}

const gotLock = app.requestSingleInstanceLock();
trace(`Single-instance lock: ${gotLock ? 'acquired' : 'not acquired'}.`);
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  app.whenReady().then(async () => {
    trace(`App ready; packaged=${app.isPackaged}; userData=${app.getPath('userData')}.`);
    if (!DEV_URL) {
      session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
        cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } });
      });
    }
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

    const dataDir = app.getPath('userData');
    const dbFile = path.join(dataDir, 'pc-companion.db');
    let db: DatabaseSync = openDatabase(dbFile);
    let store = new EventStore(db);
    const settings = new SettingsStore(path.join(dataDir, 'settings.json'));

    const send = (channel: string, payload?: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };
    const notifyEvents = () => send(CH.eventsChanged);

    // Late-bound proxies so "clear data" can swap the underlying store/db safely.
    const storeProxy = new Proxy({} as EventStore, { get: (_t, p) => (store as never)[p] });
    const logger = new AppLogger(storeProxy, notifyEvents);
    const monitor = new SystemMonitor((s) => send(CH.sample, s), logger);
    const collector = new EventCollector(storeProxy, () => monitor.buffer.all(), logger, notifyEvents);

    registerIpc({
      store: storeProxy, monitor, collector, settings, getWindow: () => win, dataDir,
      clearDatabase: () => { store.clearAll(); },
    });

    createWindow();
    void monitor.start().then(() => collector.start());
    void db;
    if (process.env.PCC_SMOKE === '1') void runSmoke();
  });

  app.on('window-all-closed', () => { app.quit(); });
}
