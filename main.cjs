// Proceso principal de Electron: ventana, protocolo app://, almacenamiento local, red y llamadas a motores de IA.
const { app, BrowserWindow, ipcMain, protocol, net, dialog, safeStorage, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

const ROOT = __dirname;
// el nombre del producto lleva tilde: el agente de usuario debe ser ASCII para las cabeceras HTTP
app.userAgentFallback = app.userAgentFallback.replace(/[^\x20-\x7e]/g, 'a');
let DATA; // carpeta de datos del usuario
const SECRET_KEYS = ['anthropicKey', 'openaiKey', 'localKey', 'geminiKey', 'deepseekKey'];
const KEY_BY_SLOT = { local: 'localKey', gemini: 'geminiKey', deepseek: 'deepseekKey', cloud: 'openaiKey' };

// Gemini solo reconoce https://www.youtube.com/watch?v=ID: cualquier otra forma la descarga como página web (text/html)
function youtubeWatchUrl(raw) {
  const t = String(raw || '').trim();
  let id = null;
  try {
    const u = new URL(t.startsWith('http') ? t : 'https://' + t);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
    if (host === 'youtu.be') id = u.pathname.split('/')[1];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = u.searchParams.get('v');
      if (!id) { const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/); if (m) id = m[1]; }
      if (!id && u.searchParams.get('list')) throw new Error('Ese enlace es de una lista de reproducción. Abre un video de la lista y copia el enlace de ese video (debe contener «watch?v=»).');
    }
  } catch (e) { if (/lista de reproducción/.test(e.message)) throw e; }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error('No reconozco el enlace como un video de YouTube. Debe verse así: https://www.youtube.com/watch?v=XXXXXXXXXXX');
  return `https://www.youtube.com/watch?v=${id}`;
}
function toDurationSec(v, label) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const t = String(v).trim().toLowerCase().replace(',', '.');
  let m = t.match(/^(\d+(?:\.\d+)?)\s*s?$/); if (m) return +(+m[1]).toFixed(3);
  m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/); if (m) return +((+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3])).toFixed(3);
  m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:eg)?)?$/);
  if (m && (m[1] || m[2] || m[3])) return +((+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0))).toFixed(3);
  throw new Error(`No entendí el tiempo «${v}» en ${label}. Escríbelo como 90, 1:30 o 1m30s.`);
}
function dataPath(...p) { return path.join(DATA, ...p); }
function readJSON(file, def) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return def; } }
function writeJSON(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj, null, 1)); fs.renameSync(tmp, file); }
const safeName = s => String(s).replace(/[^a-z0-9_\-]/gi, '');

function loadSettings() {
  const s = readJSON(dataPath('settings.json'), {});
  for (const k of SECRET_KEYS) {
    if (s[k + 'Enc'] && safeStorage.isEncryptionAvailable()) { try { s[k] = safeStorage.decryptString(Buffer.from(s[k + 'Enc'], 'base64')); } catch { s[k] = ''; } }
    delete s[k + 'Enc'];
  }
  return s;
}
function saveSettings(s) {
  const out = Object.assign({}, s);
  for (const k of SECRET_KEYS) {
    if (out[k] && safeStorage.isEncryptionAvailable()) out[k + 'Enc'] = safeStorage.encryptString(out[k]).toString('base64');
    else if (out[k]) out[k + 'Enc'] = undefined;
    if (safeStorage.isEncryptionAvailable()) delete out[k];
  }
  writeJSON(dataPath('settings.json'), out);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, backgroundColor: '#0d1117', title: 'Cámara de Sorteos 3D',
    webPreferences: { preload: path.join(ROOT, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  win.loadURL('app://local/src/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  if (process.env.SORTEOS_DEBUG) {
    win.webContents.on('console-message', (_e, level, msg, line, src) => console.log(`[renderer:${level}] ${msg} (${src}:${line})`));
    win.webContents.on('did-finish-load', () => console.log('[main] did-finish-load'));
    if (process.env.SORTEOS_SHOT) {
      const views = (process.env.SORTEOS_VIEWS || 'sorteo').split(',');
      let i = 0;
      const next = () => {
        if (i >= views.length) { app.quit(); return; }
        const v = views[i++];
        win.webContents.executeJavaScript(`document.querySelector('[data-view=${v}]').click();${process.env.SORTEOS_EVAL || ''}`).then(() => setTimeout(() => win.webContents.capturePage().then(img => { fs.writeFileSync(process.env.SORTEOS_SHOT + '-' + v + '.png', img.toPNG()); next(); }), +(process.env.SORTEOS_WAIT || 4000)));
      };
      win.webContents.once('did-finish-load', () => setTimeout(next, 9000));
    }
  }
  return win;
}

app.whenReady().then(() => {
  DATA = process.env.SORTEOS_DATA || path.join(app.getPath('userData'), 'datos');
  fs.mkdirSync(DATA, { recursive: true });
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) return new Response('Prohibido', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // ---------- almacenamiento ----------
  ipcMain.handle('settings:get', () => loadSettings());
  ipcMain.handle('settings:set', (_e, s) => { saveSettings(s); return true; });
  ipcMain.handle('store:get', (_e, name, def) => readJSON(dataPath(safeName(name) + '.json'), def));
  ipcMain.handle('store:set', (_e, name, obj) => { writeJSON(dataPath(safeName(name) + '.json'), obj); return true; });
  ipcMain.handle('data:folder', () => DATA);
  ipcMain.handle('data:open', () => shell.openPath(DATA));
  ipcMain.handle('report:save', (_e, title, md) => {
    const dir = dataPath('informes'); fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const file = path.join(dir, `${stamp}-${safeName(title).slice(0, 50) || 'informe'}.md`);
    fs.writeFileSync(file, md); return file;
  });
  ipcMain.handle('report:list', () => {
    const dir = dataPath('informes'); if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().reverse().map(f => ({ name: f, text: fs.readFileSync(path.join(dir, f), 'utf8') }));
  });
  ipcMain.handle('file:open', async (_e, filters) => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: filters || [{ name: 'Datos', extensions: ['csv', 'txt', 'json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return { name: path.basename(r.filePaths[0]), text: fs.readFileSync(r.filePaths[0], 'utf8') };
  });
  ipcMain.handle('file:save', async (_e, name, text) => {
    const r = await dialog.showSaveDialog({ defaultPath: name });
    if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, text); return r.filePath;
  });

  // ---------- red ----------
  ipcMain.handle('net:text', async (_e, url) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('Solo se admiten direcciones http(s).');
    const res = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 CamaraSorteos3D/1.0', 'Accept-Language': 'es-CO,es;q=0.9' } });
    const text = await res.text();
    return { status: res.status, url: res.url, text };
  });


  // ---------- Excel ----------
  ipcMain.handle('excel:open', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'xlsm', 'csv'] }] });
    if (r.canceled || !r.filePaths.length) return null;
    const XLSX = require('xlsx');
    return r.filePaths.map(f => {
      const wb = XLSX.readFile(f, { cellDates: false });
      return { name: path.basename(f), sheets: Object.fromEntries(wb.SheetNames.map(n => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })])) };
    });
  });

  ipcMain.handle('excel:export', async (_e, history, rep, folder, extras) => {
    if (!folder) {
      const r = await dialog.showOpenDialog({ title: 'Carpeta donde guardar los Excel actualizados', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null; folder = r.filePaths[0];
    }
    const files = await require('./excel-writer.cjs').exportAll(history, rep, folder, extras || {});
    return { folder, files };
  });
  ipcMain.handle('excel:tables', async (_e, name, sheets, folder) => {
    let file;
    if (folder) file = path.join(folder, name);
    else { const r = await dialog.showSaveDialog({ defaultPath: name, filters: [{ name: 'Excel', extensions: ['xlsx'] }] }); if (r.canceled || !r.filePath) return null; file = r.filePath; }
    await require('./excel-writer.cjs').writeTables(sheets, file);
    // copia guardada dentro de la app
    const dir = dataPath('reportes'); fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(file, path.join(dir, path.basename(file)));
    return file;
  });
  ipcMain.handle('report:saveTrend', (_e, md, fecha) => {
    const dir = dataPath('informes'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'informe-tendencias-actual.md'), md);
    fs.writeFileSync(path.join(dir, `${safeName(fecha)}-informe-tendencias.md`), md);
    return dir;
  });

  // ---------- videos de referencia ----------
  let videoWin = null;
  ipcMain.handle('video:open', (_e, url, onTop) => {
    if (!/^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(url)) throw new Error('Solo se abren enlaces de YouTube.');
    if (!videoWin || videoWin.isDestroyed()) {
      videoWin = new BrowserWindow({ width: 760, height: 520, title: 'Video de referencia', backgroundColor: '#000', webPreferences: { contextIsolation: true, sandbox: true } });
      videoWin.setMenuBarVisibility(false);
    }
    videoWin.setAlwaysOnTop(!!onTop); videoWin.loadURL(url); videoWin.show(); return true;
  });

  // ---------- Gemini: análisis de un video público de YouTube ----------
  ipcMain.handle('ai:geminiVideo', async (_e, model, videoUrl, prompt, meta) => {
    const s = loadSettings();
    if (!s.geminiKey) throw new Error('Falta la clave de API de Gemini (Configuración).');
    const part = { file_data: { file_uri: youtubeWatchUrl(videoUrl) } };
    // Gemini exige duraciones en segundos terminadas en "s" (p. ej. "90s"); se aceptan 90, 1:30, 01:01:30, 3m, 2m30s, 1h5m…
    const start = toDurationSec(meta && meta.start, 'Desde'), end = toDurationSec(meta && meta.end, 'Hasta');
    if (start != null && end != null && end <= start) throw new Error('El tramo no es válido: «Hasta» debe ser posterior a «Desde».');
    if (start != null || end != null || (meta && meta.fps)) part.video_metadata = Object.assign({}, start != null ? { start_offset: `${start}s` } : {}, end != null ? { end_offset: `${end}s` } : {}, meta && meta.fps ? { fps: meta.fps } : {});
    const res = await net.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': s.geminiKey },
      body: JSON.stringify({ contents: [{ parts: [part, { text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } }),
    });
    const j = await res.json();
    if (!res.ok) {
      const msg = (j.error && j.error.message) || JSON.stringify(j).slice(0, 300);
      if (/mime type|text\/html/i.test(msg)) throw new Error('Gemini no pudo abrir el video. Comprueba que sea público (no privado ni «no listado») y que el enlace abra un video de YouTube.');
      if (/not found|unavailable|private/i.test(msg)) throw new Error('Gemini no tiene acceso a ese video: debe ser público.');
      throw new Error(`Gemini ${res.status}: ${msg}`);
    }
    const text = ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('');
    return text;
  });

  // ---------- motores de IA ----------
  // cfg: {kind: 'anthropic'|'openai', baseUrl, model}; la clave se toma de la configuración guardada.
  ipcMain.handle('ai:call', async (_e, cfg, body) => {
    const s = loadSettings();
    let url, headers = { 'content-type': 'application/json' };
    if (cfg.kind === 'anthropic') {
      url = (cfg.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages';
      if (!s.anthropicKey) throw new Error('Falta la clave de API de Anthropic (Configuración).');
      headers['x-api-key'] = s.anthropicKey; headers['anthropic-version'] = '2023-06-01';
    } else {
      url = (cfg.baseUrl || 'http://localhost:1234/v1').replace(/\/$/, '') + '/chat/completions';
      const key = s[KEY_BY_SLOT[cfg.slot] || 'openaiKey'];
      if (key) headers.authorization = 'Bearer ' + key;
      else if (cfg.slot === 'gemini' || cfg.slot === 'deepseek') throw new Error(`Falta la clave de API de ${cfg.slot === 'gemini' ? 'Gemini' : 'DeepSeek'} (Configuración).`);
    }
    const res = await net.fetch(url, { method: 'POST', headers, body: JSON.stringify(Object.assign({ model: cfg.model }, body)) });
    const txt = await res.text();
    let json; try { json = JSON.parse(txt); } catch { throw new Error(`Respuesta no válida (${res.status}): ${txt.slice(0, 300)}`); }
    if (!res.ok) throw new Error(`Error ${res.status}: ${(json.error && (json.error.message || json.error)) || txt.slice(0, 300)}`);
    return json;
  });
  ipcMain.handle('ai:models', async (_e, cfg) => {
    const s = loadSettings();
    const base = (cfg.baseUrl || 'http://localhost:1234/v1').replace(/\/$/, '');
    const headers = {}; const key = s[KEY_BY_SLOT[cfg.slot] || 'openaiKey']; if (key) headers.authorization = 'Bearer ' + key;
    const res = await net.fetch(base + '/models', { headers });
    const j = await res.json(); return (j.data || []).map(m => m.id);
  });

  // ---------- notificaciones de escritorio ----------
  ipcMain.handle('notify', (e, title, body, view) => {
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title, body, silent: false });
    n.on('click', () => { const w = BrowserWindow.fromWebContents(e.sender); if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); e.sender.send('nav', view || 'casos'); } });
    n.show(); return true;
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
if (process.platform === 'win32') app.setAppUserModelId('com.camara.sorteos3d');
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
