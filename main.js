'use strict';
/* SmartFlow · proceso principal de Electron.
   - Ventana única, segura (contextIsolation + sandbox) y que se muestra cuando
     ya está pintada, para que el arranque se vea instantáneo.
   - Puente mínimo con el sistema de archivos (window.desktop, ver preload.js).
   - Autoactualización desde GitHub Releases con electron-updater: descarga en
     segundo plano y se aplica al reiniciar, sin desinstalar ni reinstalar. */
const { app, BrowserWindow, ipcMain, dialog, shell, session, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;

const SMOKE = process.argv.find(a => a.startsWith('--smoke-test'));
const SMOKE_UPDATE = process.argv.find(a => a.startsWith('--smoke-update='));

app.setAppUserModelId('com.bioflow.lab');

/* La app se llamaba BioFlow. Los datos (configuración, almacenamiento local y
   copias) siguen en la carpeta de siempre aunque el nombre visible cambie.
   Si se indica --user-data-dir (las simulaciones lo usan), manda esa carpeta. */
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'BioFlow'));

/* Una sola instancia: abrir otra vez el acceso directo trae la ventana al frente. */
if (!SMOKE && !SMOKE_UPDATE && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win = null;
/* Cierre en dos pasos: la página guarda lo pendiente (y, en modo invitado,
   ofrece exportar) y luego confirma. Si no contesta a tiempo (colgada),
   se cierra igualmente. */
let allowClose = false, closeAckTimer = null;
const userDir = () => app.getPath('userData');
const CONFIG_FILE = () => path.join(userDir(), 'bioflow-config.json');

/* ── Configuración (archivo de datos vinculado y tamaño de ventana) ── */
function readConfig() {
  for (const f of [CONFIG_FILE(), path.join(userDir(), 'config.json')]) {
    try {
      const c = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (c && typeof c === 'object') {
        if (!c.dataFile && typeof c.file === 'string') c.dataFile = c.file;
        return c;
      }
    } catch (_) { /* sin configuración previa */ }
  }
  return {};
}
let config = {};
function writeConfig() {
  try {
    fs.mkdirSync(userDir(), { recursive: true });
    const tmp = CONFIG_FILE() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
    fs.renameSync(tmp, CONFIG_FILE());
  } catch (_) { /* no es crítico */ }
}

/* Escritura atómica: primero un temporal y luego se renombra encima. Así un
   corte de luz o un cierre a medias nunca deja el archivo de datos truncado. */
async function atomicWrite(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  await fsp.writeFile(tmp, data);
  try { await fsp.rename(tmp, file); }
  catch (e) {
    /* En Windows, un antivirus o una sincronización (OneDrive) puede bloquear
       el renombrado un instante: se copia y se borra el temporal. */
    await fsp.copyFile(tmp, file);
    await fsp.unlink(tmp).catch(() => {});
  }
}

/* ── Ventana ── */
function windowBounds() {
  const b = config.bounds;
  if (!b) return { width: 1360, height: 860 };
  const visible = screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y < a.y + a.height - 40 && b.y + 40 > a.y;
  });
  return visible ? b : { width: b.width || 1360, height: b.height || 860 };
}

function createWindow() {
  const bounds = windowBounds();
  win = new BrowserWindow({
    ...bounds,
    minWidth: 360,
    minHeight: 420,
    show: false,
    backgroundColor: '#f4f6f8',
    title: 'SmartFlow',
    icon: path.join(__dirname, 'favicon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      backgroundThrottling: true,
      v8CacheOptions: 'bypassHeatCheck'
    }
  });
  win.removeMenu();
  if (config.maximized && !SMOKE) win.maximize();

  win.once('ready-to-show', () => { if (!SMOKE && !SMOKE_UPDATE) win.show(); });

  /* Nada de navegar fuera de la app: los enlaces externos se abren en el navegador. */
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) {
      e.preventDefault();
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    config.maximized = win.isMaximized();
    if (!config.maximized && !win.isMinimized()) config.bounds = win.getBounds();
    writeConfig();
  };
  win.on('close', (e) => {
    saveBounds();
    if (allowClose || SMOKE || SMOKE_UPDATE) return;
    e.preventDefault();
    win.webContents.send('bf:closeRequest');
    clearTimeout(closeAckTimer);
    closeAckTimer = setTimeout(() => { allowClose = true; if (win && !win.isDestroyed()) win.close(); }, 3000);
  });
  win.on('session-end', () => { allowClose = true; });
  win.webContents.on('render-process-gone', () => { allowClose = true; });
  win.on('closed', () => { win = null; });

  win.loadFile(path.join(__dirname, 'bioflow.html'));
}

/* ── Permisos: sólo lo que la app usa (avisos y portapapeles) ── */
function hardenSession() {
  const allowed = new Set(['notifications', 'clipboard-read', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));
}

/* ── Puente de archivos ── */
const JSON_FILTER = [{ name: 'Datos SmartFlow', extensions: ['json'] }];
function defaultDir() {
  if (config.dataFile) return path.dirname(config.dataFile);
  return app.getPath('documents');
}
const ok = (o) => Object.assign({ ok: true }, o || {});
const fail = (e) => ({ ok: false, error: String(e && e.message || e) });

ipcMain.handle('bf:closeAck', () => { clearTimeout(closeAckTimer); return ok(); });
ipcMain.handle('bf:closeConfirm', () => {
  clearTimeout(closeAckTimer);
  allowClose = true;
  setImmediate(() => { if (win && !win.isDestroyed()) win.close(); });
  return ok();
});

ipcMain.handle('bf:getConfig', () => ({ dataFile: config.dataFile || null }));

ipcMain.handle('bf:read', async () => {
  if (!config.dataFile) return { ok: false, error: 'sin archivo' };
  try { return ok({ text: await fsp.readFile(config.dataFile, 'utf8'), path: config.dataFile }); }
  catch (e) { return fail(e); }
});

ipcMain.handle('bf:write', async (_e, text) => {
  if (!config.dataFile) return { ok: false, error: 'sin archivo' };
  if (typeof text !== 'string') return { ok: false, error: 'tipo' };
  try { await atomicWrite(config.dataFile, text); return ok(); }
  catch (e) { return fail(e); }
});

ipcMain.handle('bf:pickCreate', async () => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Crear archivo de datos',
    defaultPath: path.join(defaultDir(), 'bioflow-datos.json'),
    filters: JSON_FILTER
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  let text = '';
  try { text = await fsp.readFile(r.filePath, 'utf8'); } catch (_) { /* nuevo */ }
  config.dataFile = r.filePath; writeConfig();
  return ok({ path: r.filePath, text });
});

ipcMain.handle('bf:pickOpen', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Abrir archivo de datos',
    defaultPath: defaultDir(),
    filters: JSON_FILTER,
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const p = r.filePaths[0];
  try {
    const text = await fsp.readFile(p, 'utf8');
    config.dataFile = p; writeConfig();
    return ok({ path: p, text });
  } catch (e) { return fail(e); }
});

ipcMain.handle('bf:unlink', () => { delete config.dataFile; writeConfig(); return ok(); });

const SAVE_FILTERS = {
  pdf: [{ name: 'PDF', extensions: ['pdf'] }],
  json: [{ name: 'JSON', extensions: ['json'] }],
  csv: [{ name: 'CSV', extensions: ['csv'] }],
  txt: [{ name: 'Texto', extensions: ['txt'] }],
  html: [{ name: 'Página HTML', extensions: ['html', 'htm'] }],
  zip: [{ name: 'ZIP', extensions: ['zip'] }],
  xlsx: [{ name: 'Excel', extensions: ['xlsx'] }],
  png: [{ name: 'Imagen PNG', extensions: ['png'] }],
  ics: [{ name: 'Calendario', extensions: ['ics'] }],
  bioflow: [{ name: 'Copia cifrada de SmartFlow', extensions: ['bioflow'] }]
};
async function askSavePath(name, ext) {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(config.lastExportDir || app.getPath('documents'), String(name || 'export').replace(/[\\/:*?"<>|]+/g, '_')),
    filters: (SAVE_FILTERS[ext] || []).concat([{ name: 'Todos los archivos', extensions: ['*'] }])
  });
  if (r.canceled || !r.filePath) return null;
  config.lastExportDir = path.dirname(r.filePath); writeConfig();
  return r.filePath;
}

ipcMain.handle('bf:saveBytes', async (_e, name, b64, ext) => {
  try {
    const p = await askSavePath(name, String(ext || '').toLowerCase());
    if (!p) return { ok: false, canceled: true };
    await atomicWrite(p, Buffer.from(String(b64 || ''), 'base64'));
    return ok({ path: p });
  } catch (e) { return fail(e); }
});

/* PDF: el HTML de la hoja se pinta en una ventana oculta y aislada y se
   imprime a PDF con el motor de Chromium (A4, sin márgenes añadidos). */
ipcMain.handle('bf:exportPdf', async (_e, name, html) => {
  let pdfWin = null;
  try {
    const p = await askSavePath(name, 'pdf');
    if (!p) return { ok: false, canceled: true };
    pdfWin = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false, nodeIntegration: false }
    });
    const tmp = path.join(app.getPath('temp'), 'bioflow-pdf-' + process.pid + '-' + Date.now() + '.html');
    await fsp.writeFile(tmp, String(html || ''), 'utf8');
    try {
      await pdfWin.loadFile(tmp);
      const buf = await pdfWin.webContents.printToPDF({ printBackground: true, pageSize: 'A4', preferCSSPageSize: true, margins: { marginType: 'none' } });
      await atomicWrite(p, buf);
    } finally { fsp.unlink(tmp).catch(() => {}); }
    return ok({ path: p });
  } catch (e) { return fail(e); }
  finally { if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy(); }
});

ipcMain.handle('bf:openPath', async (_e, p) => {
  if (typeof p !== 'string' || !p) return fail('ruta');
  const err = await shell.openPath(p);
  return err ? fail(err) : ok();
});
ipcMain.handle('bf:showInFolder', (_e, p) => {
  if (typeof p !== 'string' || !p) return fail('ruta');
  shell.showItemInFolder(p); return ok();
});

/* ── Autoactualización ──
   Se carga en diferido (tras pintar la ventana) para no retrasar el arranque. */
let updater = null;
let updState = { state: 'idle', version: null, percent: 0, error: '' };
function sendUpd(patch) {
  updState = Object.assign({}, updState, patch);
  if (win && !win.isDestroyed()) win.webContents.send('bf:update', updState);
}
function getUpdater() {
  if (updater) return updater;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  if (SMOKE_UPDATE) {
    /* Sólo en la simulación de CI: un servidor local hace de GitHub. */
    const url = SMOKE_UPDATE.split('=')[1];
    if (/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) autoUpdater.setFeedURL({ provider: 'generic', url });
  }
  autoUpdater.on('checking-for-update', () => sendUpd({ state: 'checking', error: '' }));
  autoUpdater.on('update-not-available', () => sendUpd({ state: 'latest' }));
  autoUpdater.on('update-available', (i) => sendUpd({ state: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => sendUpd({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (i) => sendUpd({ state: 'ready', version: i.version, percent: 100 }));
  autoUpdater.on('error', (e) => sendUpd({ state: 'error', error: String(e && e.message || e).slice(0, 300) }));
  updater = autoUpdater;
  return updater;
}
ipcMain.handle('bf:updCheck', async () => {
  if (!app.isPackaged && !SMOKE_UPDATE) { sendUpd({ state: 'dev' }); return updState; }
  try { await getUpdater().checkForUpdates(); } catch (e) { sendUpd({ state: 'error', error: String(e && e.message || e).slice(0, 300) }); }
  return updState;
});
ipcMain.handle('bf:updState', () => updState);
ipcMain.handle('bf:updInstall', () => {
  if (updState.state !== 'ready') return fail('no hay actualización descargada');
  /* Instalación silenciosa encima de la actual y reapertura automática. */
  allowClose = true;
  setImmediate(() => getUpdater().quitAndInstall(true, true));
  return ok();
});
ipcMain.handle('bf:appInfo', () => ({
  version: app.getVersion(),
  packaged: app.isPackaged,
  platform: process.platform,
  osRelease: require('os').release(),
  electron: process.versions.electron
}));

/* ── Simulaciones de CI ── */
async function runSmoke() {
  const out = SMOKE.includes('=') ? SMOKE.split('=')[1] : path.join(app.getPath('temp'), 'bioflow-smoke.json');
  const errors = [];
  win.webContents.on('console-message', (e) => {
    const level = e && e.level !== undefined ? e.level : null;
    if (level === 'error' || level === 3) errors.push(String(e.message || ''));
  });
  win.webContents.on('render-process-gone', (_e, d) => errors.push('render-process-gone: ' + d.reason));
  const t0 = Date.now();
  await new Promise(r => win.webContents.once('did-finish-load', r));
  const loadMs = Date.now() - t0;
  await new Promise(r => setTimeout(r, 2500));
  const probe = await win.webContents.executeJavaScript(`({
    desktop: !!(window.desktop && window.desktop.read && window.desktop.updater),
    version: typeof APP_VERSION === 'string' ? APP_VERSION : null,
    title: document.title,
    hasSidebar: !!document.querySelector('nav, .side, #side, aside'),
    cloud: typeof window.BFCloud === 'object'
  })`).catch(e => ({ error: String(e) }));
  const res = { ok: !!probe.desktop && !!probe.version && errors.length === 0, loadMs, appVersion: app.getVersion(), probe, errors };
  fs.writeFileSync(out, JSON.stringify(res, null, 2));
  app.exit(res.ok ? 0 : 1);
}
async function runSmokeUpdate() {
  const out = path.join(app.getPath('temp'), 'bioflow-smoke-update.json');
  const log = (o) => fs.writeFileSync(out, JSON.stringify(Object.assign({ from: app.getVersion() }, o), null, 2));
  const u = getUpdater();
  u.on('update-downloaded', (i) => { log({ step: 'downloaded', to: i.version }); setTimeout(() => u.quitAndInstall(true, false), 500); });
  u.on('update-not-available', () => { log({ step: 'not-available' }); app.exit(2); });
  u.on('error', (e) => { log({ step: 'error', error: String(e && e.message || e) }); app.exit(3); });
  try { await u.checkForUpdates(); } catch (e) { log({ step: 'error', error: String(e) }); app.exit(3); }
}

/* ── Ciclo de vida ── */
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
});
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  config = readConfig();
  hardenSession();
  createWindow();
  if (SMOKE) runSmoke();
  else if (SMOKE_UPDATE) runSmokeUpdate();
});
