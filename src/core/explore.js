// Bucle de situaciones: para cada sorteo real fija el ambiente de ese día (temperatura, presión, Luna, Sol)
// y busca configuraciones de la máquina (viento, cámara, tubo, balotas, tiempos) cuyo sorteo simulado coincida.
// Explora al azar dentro de rangos realistas y refina alrededor de las configuraciones que más acertaron.
// La verificación repite una configuración con semillas nuevas: si de verdad reprodujera la máquina real,
// seguiría acertando más que el azar.
import { GAMES } from './games.js';
import { runDraw, DEFAULT_PARAMS } from './physics3d.js';
import { hypergeomDist, normP } from './stats.js';

export const EXPLORE_VARS = [
  { k: 'jetU', label: 'Velocidad del soplador', unit: 'm/s', min: 8, max: 20, sc: 1, on: true },
  { k: 'jetD', label: 'Boca del soplador', unit: 'cm', min: 0.12, max: 0.38, sc: 100, on: true },
  { k: 'ti', label: 'Turbulencia', unit: '%', min: 0.15, max: 0.7, sc: 100, on: true },
  { k: 'U', label: 'Recirculación del aire', unit: 'm/s', min: 1, max: 7, sc: 1, on: true },
  { k: 'swirl', label: 'Giro del aire', unit: 'rad/s', min: 0, max: 10, sc: 1, on: false },
  { k: 'suctS', label: 'Aire en el tubo de succión', unit: 'm/s', min: 8, max: 18, sc: 1, on: false },
  { k: 'Rc', label: 'Radio de la cámara', unit: 'cm', min: 0.16, max: 0.26, sc: 100, geom: true, on: true },
  { k: 'Hc', label: 'Altura del cilindro', unit: 'cm', min: 0.45, max: 0.80, sc: 100, geom: true, on: true },
  { k: 'tubeDepth', label: 'Profundidad del tubo', unit: '%', min: 0.60, max: 0.75, sc: 100, geom: true, on: true },
  { k: 'mass', label: 'Masa de la balota', unit: 'g', min: 0.0025, max: 0.0030, sc: 1000, on: false },
  { k: 'massTol', label: 'Diferencia de masa entre balotas', unit: '%', min: 0, max: 1.5, sc: 1, on: false },
  { k: 'e', label: 'Rebote entre balotas', unit: '', min: 0.7, max: 0.92, sc: 1, on: false },
  { k: 'mu', label: 'Fricción', unit: '', min: 0.1, max: 0.4, sc: 1, on: false },
  { k: 'tMix', label: 'Mezcla antes de abrir', unit: 's', min: 6, max: 20, sc: 1, on: true },
  { k: 'loadGap', label: 'Intervalo al verter las balotas', unit: 's', min: 0.04, max: 0.12, sc: 1, on: false },
];
// Campos del ambiente del día que se fijan en cada simulación
export const CTX_KEYS = ['tempC', 'presKPa', 'moonElev', 'moonAz', 'moonDistKm', 'sunElev', 'sunAz'];

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function applyConfig(base, cfg, ctx, game) {
  const p = Object.assign({}, DEFAULT_PARAMS, base);
  const geom = {};
  for (const [k, v] of Object.entries(cfg || {})) { const d = EXPLORE_VARS.find(x => x.k === k); if (d && d.geom) geom[k] = v; else p[k] = v; }
  for (const k of CTX_KEYS) if (ctx && ctx[k] != null) p[k] = ctx[k];
  const mainId = GAMES[game].stages[0].id;
  p.geom = Object.assign({}, base.geom || {}, { [mainId]: Object.assign({}, (base.geom || {})[mainId] || {}, geom) });
  return p;
}

export function scoreHits(sim, target) {
  const s = new Set(target.stages[0]); let h = 0; for (const k of sim[0]) if (s.has(k)) h++;
  const sup = target.stages[1] && sim[1] ? sim[1][0] === target.stages[1][0] : null;
  return { h, sup };
}

// Una tanda del bucle. elites: { targetId: [{cfg, h, sup}] } ordenados de mejor a peor.
export function exploreBatch({ game, base, targets, elites = {}, vars, iters, seed0, exploit = 0.6, saveMin = 3, onSim }) {
  const G = GAMES[game], r = rng(seed0 * 7919 + 13);
  const act = vars.filter(v => v.on);
  const rows = [], byHits = new Array(G.stages[0].draw + 1).fill(0), superHits = { n: 0, ok: 0 }, perTarget = {}, byOrigin = { explorar: [0, 0], refinar: [0, 0] };
  for (let i = 0; i < iters; i++) {
    const target = targets[Math.floor(r() * targets.length)];
    const el = elites[target.id] || [];
    let cfg = {}, origen = 'explorar', padre = null;
    if (el.length && r() < exploit) {
      // refinar: perturbar una configuración élite; cuanto mejor acertó, más pequeño el ajuste
      const pick = el[Math.floor(Math.pow(r(), 2) * el.length)];
      const scale = 0.30 / (1 + Math.max(0, pick.h - 2));
      for (const v of act) { const span = v.max - v.min, base0 = pick.cfg[v.k] ?? (v.min + v.max) / 2; cfg[v.k] = Math.min(v.max, Math.max(v.min, base0 + (r() * 2 - 1) * span * scale)); }
      origen = 'refinar'; padre = pick.h;
    } else for (const v of act) cfg[v.k] = v.min + r() * (v.max - v.min);
    for (const k in cfg) cfg[k] = +cfg[k].toPrecision(5);
    const seed = (seed0 * 1000003 + i * 7907 + 1) >>> 0;
    const p = applyConfig(base, cfg, target.ctx, game);
    const res = runDraw(G, [p], seed), sim = res.map(s => s.map(b => b.key));
    if (sim[0].length < G.stages[0].draw) continue;
    const { h, sup } = scoreHits(sim, target);
    byHits[h]++; if (sup !== null) { superHits.n++; if (sup) superHits.ok++; }
    byOrigin[origen][0]++; byOrigin[origen][1] += h;
    const pt = perTarget[target.id] = perTarget[target.id] || [0, 0, 0]; pt[0]++; pt[1] += h; pt[2] = Math.max(pt[2], h);
    if (h >= saveMin) rows.push({ id: `${target.id}-${seed}`, at: new Date().toISOString(), targetId: target.id, sorteo: target.sorteo, fecha: target.fecha, real: target.stages, sim, h, sup, seed, cfg, origen, padre, tiempos: res.map(s => s.map(b => +b.t.toFixed(1))) });
    if (onSim) onSim(i + 1, iters);
  }
  return { rows, byHits, superHits, perTarget, byOrigin, sims: byHits.reduce((a, b) => a + b, 0) };
}

// Repite una configuración con R semillas nuevas contra el mismo sorteo real
export function verifyConfig({ game, base, cfg, target, R = 30, seed0 = 424242, h0 }) {
  const G = GAMES[game], n = G.stages[0].balls.length, k = G.stages[0].draw;
  const hits = [], dist = new Array(k + 1).fill(0); let supOk = 0, supN = 0;
  for (let j = 0; j < R; j++) {
    const p = applyConfig(base, cfg, target.ctx, game);
    const res = runDraw(G, [p], (seed0 + j * 104729) >>> 0), sim = res.map(s => s.map(b => b.key));
    if (sim[0].length < k) continue;
    const { h, sup } = scoreHits(sim, target); hits.push(h); dist[h]++; if (sup !== null) { supN++; if (sup) supOk++; }
  }
  const N = hits.length, m = hits.reduce((a, b) => a + b, 0) / (N || 1), mu = k * k / n;
  const sd = Math.sqrt(k * (k / n) * ((n - k) / n) * ((n - k) / (n - 1)));
  const z = N ? (m - mu) / (sd / Math.sqrt(N)) : 0, p = z > 0 ? normP(z) / 2 : 1;
  const pmf = hypergeomDist(n, k, k), lvl = h0 ?? Math.max(3, k - 2), pGe = pmf.slice(lvl).reduce((a, b) => a + b, 0);
  const obsGe = dist.slice(lvl).reduce((a, b) => a + b, 0);
  return { R: N, media: +m.toFixed(3), azar: +mu.toFixed(3), z: +z.toFixed(2), p: +p.toFixed(4), dist, nivel: lvl, obsGe, espGe: +(N * pGe).toFixed(3), probEstimada: +((obsGe + pGe * 2) / (N + 2)).toFixed(5), probAzar: +pGe.toExponential(3), superAciertos: supN ? `${supOk}/${supN}` : null };
}

// Probabilidad por azar de cada número de aciertos contra un sorteo fijo
export function chanceByHits(game) { const st = GAMES[game].stages[0]; return hypergeomDist(st.balls.length, st.draw, st.draw); }
