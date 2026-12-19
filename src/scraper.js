// Descarga de resultados oficiales desde la web (se ejecuta en el computador del usuario).
// El formato de las páginas puede cambiar: se usa una lectura heurística y, si falla, el motor de IA configurado.
import { GAMES } from './core/games.js';
import { COLORLOTO_COLORS } from './core/games.js';

export const DEFAULT_SOURCES = {
  colorloto: { list: 'https://www.baloto.com/colorloto/resultados?page={page}', detail: 'https://www.baloto.com/colorloto/resultados/{n}', detailRe: '/colorloto/resultados/(\\d+)' },
  baloto: { list: 'https://www.baloto.com/resultados?page={page}', detail: 'https://www.baloto.com/resultados-baloto/{n}', detailRe: '/resultados-baloto/(\\d+)' },
  revancha: { list: 'https://www.baloto.com/resultados?page={page}', detail: 'https://www.baloto.com/resultados-revancha/{n}', detailRe: '/resultados-revancha/(\\d+)' },
  miloto: { list: 'https://www.baloto.com/miloto/resultados?page={page}', detail: '', detailRe: '/miloto/resultados-miloto/(\\d+)' },
};

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
export function spanishDate(text) {
  const m = text.match(/(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|sept?iembre|octubre|noviembre|diciembre)\s+(?:de|del)\s+(\d{4})/i);
  if (m) return `${m[3]}-${String(MESES[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const n = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/); if (n) return `${n[3]}-${n[2].padStart(2, '0')}-${n[1].padStart(2, '0')}`;
  const i = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/); if (i) return i[0];
  return null;
}

const COLOR_TOKENS = [
  [0, /amarill|yellow/i], [1, /azul|blue/i], [2, /rojo|red\b|-red|red-/i], [3, /verde|green/i], [4, /blanc|white/i], [5, /negr|black/i],
];
function colorFromString(s) {
  if (!s) return -1;
  for (const [ci, re] of COLOR_TOKENS) if (re.test(s)) return ci;
  const hex = s.match(/#([0-9a-f]{6}|[0-9a-f]{3})\b/i) || s.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (hex) {
    let rgb;
    if (hex[0].startsWith('#')) { let h = hex[1]; if (h.length === 3) h = h.split('').map(c => c + c).join(''); rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    else rgb = [+hex[1], +hex[2], +hex[3]];
    let best = -1, bd = 1e9;
    COLORLOTO_COLORS.forEach((c, ci) => { const h = c.hex.slice(1); const q = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); const d = (q[0] - rgb[0]) ** 2 + (q[1] - rgb[1]) ** 2 + (q[2] - rgb[2]) ** 2; if (d < bd) { bd = d; best = ci; } });
    return bd < 9000 ? best : -1;
  }
  return -1;
}
function elementColor(el) {
  for (let e = el, depth = 0; e && depth < 4; e = e.parentElement, depth++) {
    const s = [e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className, e.getAttribute && e.getAttribute('style'), e.getAttribute && e.getAttribute('data-color'), e.getAttribute && e.getAttribute('title'), e.getAttribute && e.getAttribute('aria-label')].join(' ');
    const c = colorFromString(s); if (c >= 0) return c;
    const img = e.querySelector && e.querySelector('img'); if (img) { const ci = colorFromString((img.getAttribute('src') || '') + ' ' + (img.getAttribute('alt') || '')); if (ci >= 0) return ci; }
  }
  return -1;
}


// Número de sorteo en el texto de una página de detalle. Acepta "SORTEO 2.728", "Sorteo #243", "Sorteo No. 657".
// Ignora "…VIDEO OFICIAL DEL SORTEO 11 23 29…" (ahí lo que sigue son las balotas, no el número).
export function numeroSorteo(text) {
  const re = /(del\s+)?sorteo\s*(?:n[°ºo.]*\s*|#\s*)?(\d{1,3}(?:[.,\s]\d{3})+|\d{1,5})(?!\s*-?\s*\d{1,2}\b\s*-?\s*\d{1,2}\b)/gi;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) continue;
    const n = +m[2].replace(/[.,\s]/g, '');
    if (n >= 1) return n;
  }
  return null;
}

// Busca en el documento la primera secuencia de elementos-hoja con números válidos
function findBalls(doc, game) {
  const need = game.stages.reduce((a, s) => a + s.draw, 0);
  const maxN = Math.max(...game.stages.map(s => s.balls.length));
  const leaves = [...doc.body.querySelectorAll('*')].filter(e => e.children.length === 0 && /^\s*\d{1,2}\s*$/.test(e.textContent) && !['SCRIPT', 'STYLE', 'OPTION'].includes(e.tagName));
  for (let i = 0; i + need <= leaves.length; i++) {
    const run = leaves.slice(i, i + need);
    const nums = run.map(e => +e.textContent.trim());
    if (nums.some(n => n < 1 || n > maxN)) continue;
    // deben compartir un ancestro cercano (mismo bloque de resultados)
    let anc = run[0].parentElement, ok = false;
    for (let d = 0; d < 5 && anc; d++, anc = anc.parentElement) { if (run.every(e => anc.contains(e))) { ok = true; break; } }
    if (!ok) continue;
    return { nums, els: run, block: anc };
  }
  return null;
}

export function parseDetail(html, gameId) {
  const game = GAMES[gameId];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const text = doc.body ? doc.body.textContent.replace(/\s+/g, ' ') : '';
  const sorteoM = numeroSorteo(text);
  const found = findBalls(doc, game);
  if (!found) return { ok: false, reason: 'No se encontraron las balotas en la página', text: text.slice(0, 4000), html: html.slice(0, 20000) };
  const out = { ok: true, fecha: spanishDate(text), sorteo: sorteoM };
  if (gameId === 'colorloto') {
    const cols = found.els.map(elementColor);
    if (cols.some(c => c < 0)) return { ok: false, reason: 'Se leyeron los números pero no los colores', nums: found.nums, snippet: found.block.outerHTML.slice(0, 8000) };
    out.stages = [found.nums.map((n, i) => cols[i] * 7 + n - 1)];
  } else {
    const s0 = game.stages[0].draw;
    out.stages = [found.nums.slice(0, s0).map(n => n - 1)];
    if (game.stages[1]) out.stages.push(found.nums.slice(s0).map(n => n - 1));
  }
  return out;
}

// Extrae números de sorteo enlazados desde una página de listado
export function listDrawNumbers(html, src) {
  const re = new RegExp(src.detailRe, 'g'); const set = new Set(); let m;
  while ((m = re.exec(html))) set.add(+m[1]);
  return [...set].sort((a, b) => b - a);
}

// Lee las filas de una página de listado de baloto.com (una fila por sorteo: fecha, balotas y enlace al detalle).
// En ColorLoto el color de cada balota está en la clase CSS (balota-yellow, balota-blue, …): se lee de ahí.
// No usa DOM (sirve igual en la app y en las pruebas). Devuelve [{sorteo, fecha, stages}] solo de ese juego.
const CLASE_COLOR = { yellow: 0, blue: 1, red: 2, green: 3, white: 4, black: 5 };
const quitarEtiquetas = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
export function parseList(html, gameId, src = DEFAULT_SOURCES[gameId]) {
  const game = GAMES[gameId], out = [];
  const reRef = new RegExp(src.detailRe);
  const filas = html.split(/<tr[\s>]/i).slice(1);
  for (const f0 of filas) {
    const f = f0.split(/<\/tr>/i)[0];
    const href = (f.match(/href="([^"]+)"/i) || [])[1]; if (!href) continue;
    const m = href.match(reRef); if (!m) continue;
    const sorteo = +m[1];
    const texto = quitarEtiquetas(f), fecha = spanishDate(texto);
    if (gameId === 'colorloto') {
      const balls = [...f.matchAll(/balota-(yellow|blue|red|green|white|black)\b[^>]*>(?:\s*<[^>]+>)*\s*(\d)\s*</gi)].map(x => CLASE_COLOR[x[1].toLowerCase()] * 7 + (+x[2]) - 1);
      if (balls.length !== 6) continue;
      out.push({ sorteo, fecha, stages: [balls] });
    } else {
      const sinFecha = texto.replace(/\d{1,2}\s+de\s+[a-záéíóú]+\s+(?:de|del)\s+\d{4}/i, ' ');
      const nums = (sinFecha.match(/\b\d{1,2}\b/g) || []).map(Number);
      const s0 = game.stages[0].draw, need = s0 + (game.stages[1] ? 1 : 0);
      if (nums.length < need) continue;
      const v = nums.slice(-need);
      const stages = [v.slice(0, s0).map(x => x - 1).sort((a, b) => a - b)];
      if (game.stages[1]) stages.push([v[s0] - 1]);
      out.push({ sorteo, fecha, stages });
    }
  }
  return out;
}

// ¿El sorteo leído tiene forma válida?
function valido(gameId, d) {
  const G = GAMES[gameId];
  return d && d.fecha && G.stages.every((st, si) => { const s = d.stages && d.stages[si]; return Array.isArray(s) && s.length === st.draw && s.every(k => Number.isInteger(k) && k >= 0 && k < st.balls.length) && new Set(s).size === s.length; });
}

// Sincroniza un juego. Primero lee las filas de los listados (traen todo, incluido el color en ColorLoto);
// solo si una página no se deja leer así, entra al detalle de cada sorteo (y, si tampoco, al motor de IA).
// El número de sorteo SIEMPRE sale del enlace oficial (…/resultados-baloto/2728), nunca del texto.
// todas = true recorre todas las páginas (verificación completa); si no, se detiene al llegar a lo ya guardado.
export async function syncGame(gameId, history, { sources, maxPages = 3, todas = false, onLog = () => { }, aiExtract = null, signal = {} } = {}) {
  const src = Object.assign({}, DEFAULT_SOURCES[gameId], (sources || {})[gameId] || {});
  const have = new Set(history.map(d => d.sorteo).filter(Boolean));
  const added = [], failed = [], leidos = [], vistos = new Set();
  const tope = todas ? 400 : maxPages;
  for (let page = 1; page <= tope && !signal.stop; page++) {
    const url = src.list.replace('{page}', page);
    onLog(`Leyendo listado ${url}`);
    let res; try { res = await window.api.net.text(url); } catch (e) { onLog(`No se pudo leer el listado: ${e.message}`); break; }
    const filas = parseList(res.text, gameId, src).filter(d => valido(gameId, d));
    if (filas.length) {
      // si la página no trae nada que no se haya leído ya (p. ej. el sitio repite la última), se terminó
      if (filas.every(d => vistos.has(d.sorteo))) break;
      filas.forEach(d => vistos.add(d.sorteo));
      leidos.push(...filas);
      const nuevas = filas.filter(d => !have.has(d.sorteo));
      for (const d of nuevas) { added.push(Object.assign({}, d, { fuente: src.list.replace('?page={page}', '') })); have.add(d.sorteo); onLog(`Sorteo ${d.sorteo} (${d.fecha}) leído del listado.`); }
      if (!nuevas.length && !todas) { onLog('Sin sorteos nuevos en esta página.'); break; }
      if (todas && !listDrawNumbers(res.text, src).length) break;
      continue;
    }
    // respaldo: páginas de detalle
    const nums = listDrawNumbers(res.text, src).filter(n => !have.has(n));
    if (!nums.length) { onLog('Sin sorteos nuevos en esta página.'); if (page > 1 || todas) break; continue; }
    for (const n of nums) {
      if (signal.stop) break;
      if (!src.detail) break;
      const durl = src.detail.replace('{n}', n);
      await new Promise(r => setTimeout(r, 350));
      let d; try { d = await window.api.net.text(durl); } catch (e) { failed.push({ n, reason: e.message }); continue; }
      let r = parseDetail(d.text, gameId);
      if (!r.ok && aiExtract) {
        onLog(`Sorteo ${n}: ${r.reason}. Consultando al motor de IA…`);
        try { const ai = await aiExtract(r.snippet || r.html || r.text, gameId, n); if (ai && ai.stages) r = Object.assign({ ok: true, fecha: ai.fecha || r.fecha || null }, ai); } catch (e) { onLog(`IA: ${e.message}`); }
      }
      if (!r.ok) { failed.push({ n, reason: r.reason }); onLog(`Sorteo ${n}: ${r.reason}`); continue; }
      if (r.sorteo && r.sorteo !== n) onLog(`Aviso: la página dice sorteo ${r.sorteo} pero el enlace oficial es ${n}; se usa ${n}.`);
      r.sorteo = n;
      if (!valido(gameId, r)) { failed.push({ n, reason: 'Lectura con forma inválida' }); continue; }
      added.push({ fecha: r.fecha, sorteo: n, stages: r.stages, fuente: durl }); have.add(n);
      onLog(`Sorteo ${n} (${r.fecha || 'sin fecha'}) leído.`);
    }
  }
  return { added, failed, leidos };
}
