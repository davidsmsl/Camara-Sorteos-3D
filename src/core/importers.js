// Importación de libros de Excel con históricos (formatos del usuario y variantes con encabezados similares).
// Entrada: { nombreHoja: filas[][] } con celdas número, texto o Date. Salida: sorteos por juego + informe.
import { GAMES, COLORLOTO_COLORS } from './games.js';

const norm = (s) => String(s ?? '').replace(/³/g, '3').replace(/²/g, '2').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[°º]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const COLOR_IDX = Object.fromEntries(COLORLOTO_COLORS.map((c, i) => [norm(c.name), i]));

function toISO(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
  if (typeof v === 'string') {
    let m = v.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
    m = v.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const r = (rows[i] || []).map(norm);
    if (r.some(c => /sorteo/.test(c)) && r.filter(Boolean).length >= 5) return { idx: i, cols: r };
  }
  return null;
}
function envOf(get) {
  const t = num(get('temp_nocturna_c') ?? get('temp_a_la_hora_del_sorteo_c')), pr = num(get('presion_kpa')), g = num(get('gravedad_local_m_s2'));
  const e = {};
  if (t !== null && !isNaN(t)) e.tempC = t;
  if (pr !== null && !isNaN(pr)) e.presKPa = pr;
  if (g !== null && !isNaN(g)) e.g = g;
  return Object.keys(e).length ? e : null;
}

export function importWorkbook(sheets, fuente = 'Excel') {
  const out = { colorloto: [], miloto: [], baloto: [], revancha: [] };
  const report = [];
  for (const [name, rows] of Object.entries(sheets)) {
    const h = findHeader(rows); if (!h) continue;
    const ix = Object.fromEntries(h.cols.map((c, i) => [c, i]));
    const has = (...k) => k.every(x => x in ix);
    const colAny = (...k) => k.find(x => x in ix);
    const kSorteo = colAny('sorteo_id', 'n_sorteo', 'no_sorteo', 'sorteo', 'numero_sorteo');
    const kFecha = colAny('fecha_iso', 'fecha');
    const kinds = [];
    if (has('n1', 'color_1')) kinds.push('colorloto-dataset');
    else if (h.cols.some(c => /^balota_1/.test(c))) kinds.push('colorloto-visual');
    if (has('m1', 'm2', 'm3', 'm4', 'm5')) kinds.push('miloto');
    if (has('b1', 'b2', 'b3', 'b4', 'b5')) kinds.push('baloto');
    if (has('r1', 'r2', 'r3', 'r4', 'r5')) kinds.push('revancha');
    if (!kinds.length || !kSorteo) continue;
    const stat = { hoja: name, tipos: kinds, filas: 0, invalidas: [] };
    for (let ri = h.idx + 1; ri < rows.length; ri++) {
      const r = rows[ri]; if (!r) continue;
      const get = (k) => (k in ix ? r[ix[k]] : null);
      const sorteo = num(get(kSorteo)); if (!sorteo || isNaN(sorteo)) continue;
      const fecha = kFecha ? toISO(get(kFecha)) : null, env = envOf(get);
      stat.filas++;
      for (const kind of kinds) {
        let stages = null, game = kind.split('-')[0];
        if (kind === 'colorloto-dataset') {
          const keys = [1, 2, 3, 4, 5, 6].map(i => { const n = num(get('n' + i)), c = COLOR_IDX[norm(get('color_' + i))]; return n >= 1 && n <= 7 && c !== undefined ? c * 7 + n - 1 : null; });
          if (keys.every(k => k !== null) && new Set(keys).size === 6) stages = [keys];
        } else if (kind === 'colorloto-visual') {
          const keys = h.cols.map((c, i) => [c, r[i]]).filter(([c]) => /^balota_\d/.test(c)).map(([, v]) => { const m = String(v ?? '').match(/(\d)\s*([a-zA-ZáéíóúÁÉÍÓÚ]+)/); if (!m) return null; const c = COLOR_IDX[norm(m[2])]; return c === undefined ? null : c * 7 + (+m[1]) - 1; });
          if (keys.length === 6 && keys.every(k => k !== null) && new Set(keys).size === 6) stages = [keys];
        } else if (kind === 'miloto') {
          const ns = [1, 2, 3, 4, 5].map(i => num(get('m' + i)));
          if (ns.every(n => n >= 1 && n <= 39) && new Set(ns).size === 5) stages = [ns.map(n => n - 1)];
        } else {
          const p = kind === 'baloto' ? 'b' : 'r';
          const ns = [1, 2, 3, 4, 5].map(i => num(get(p + i)));
          const sb = num(get(colAny(`super_balota_${p}`, 'super_balota', 'superbalota', 'sb')));
          if (ns.every(n => n >= 1 && n <= 43) && new Set(ns).size === 5 && sb >= 1 && sb <= 16) stages = [ns.map(n => n - 1), [sb - 1]];
        }
        if (stages) out[game].push({ fecha, sorteo, stages, env, fuente: `${fuente} · ${name}` });
        else stat.invalidas.push(`${game} ${sorteo}`);
      }
    }
    report.push(stat);
  }
  // quitar duplicados (el mismo sorteo puede venir en varias hojas)
  const summary = {};
  for (const g of Object.keys(out)) {
    const seen = new Map();
    for (const d of out[g]) { const prev = seen.get(d.sorteo); if (!prev) seen.set(d.sorteo, d); else if (!prev.env && d.env) seen.set(d.sorteo, Object.assign({}, prev, { env: d.env })); }
    out[g] = [...seen.values()].sort((a, b) => a.sorteo - b.sorteo);
    if (out[g].length) {
      const ids = out[g].map(d => d.sorteo), lo = ids[0], hi = ids[ids.length - 1];
      summary[g] = { sorteos: ids.length, desde: lo, hasta: hi, faltantes_en_el_rango: hi - lo + 1 - ids.length, con_ambiente: out[g].filter(d => d.env).length };
    }
  }
  return { draws: out, report, summary };
}

// Densidad del aire con la presión y temperatura del sorteo (la misma fórmula del Excel: ρ = P / (R·T))
export const airDensity = (presKPa, tempC) => presKPa * 1000 / (287.058 * (tempC + 273.15));
export { GAMES };
