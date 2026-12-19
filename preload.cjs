const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  settings: { get: () => inv('settings:get'), set: s => inv('settings:set', s) },
  store: { get: (n, d) => inv('store:get', n, d), set: (n, o) => inv('store:set', n, o) },
  data: { folder: () => inv('data:folder'), open: () => inv('data:open') },
  report: { save: (t, md) => inv('report:save', t, md), list: () => inv('report:list'), saveTrend: (md, f) => inv('report:saveTrend', md, f) },
  file: { open: f => inv('file:open', f), save: (n, t) => inv('file:save', n, t) },
  net: { text: url => inv('net:text', url) },
  ai: { call: (cfg, body) => inv('ai:call', cfg, body), models: cfg => inv('ai:models', cfg), geminiVideo: (m, u, p, meta) => inv('ai:geminiVideo', m, u, p, meta) },
  excel: { open: () => inv('excel:open'), export: (h, r, folder, extras) => inv('excel:export', h, r, folder, extras), tables: (name, sheets, folder) => inv('excel:tables', name, sheets, folder) },
  video: { open: (url, onTop) => inv('video:open', url, onTop) },
  notify: (title, body, view) => inv('notify', title, body, view),
  onNav: (fn) => ipcRenderer.on('nav', (_e, v) => fn(v)),
});
