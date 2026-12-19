// Worker de Monte Carlo: corre sorteos completos, compara cada uno con el histórico real
// y devuelve los casos que coinciden con sorteos pasados junto con su configuración inicial.
import { GAMES } from './core/games.js';
import { runDraw, sensitivity, DEFAULT_PARAMS, stageParams, chamberTop, behaviorMetrics, fitBehavior } from './core/physics3d.js';
import { buildModels } from './core/predict.js';
import { trendReport } from './core/report.js';
import { exploreBatch, verifyConfig } from './core/explore.js';
import { memoriaDeMezcla } from './core/mezcla.js';
import { perfilSimulado, ajustarPerfil } from './core/perfil.js';

let stop = false;
self.onmessage = (e) => {
  const d = e.data;
  if (d.type === 'stop') { stop = true; return; }
  if (d.type === 'mc') { stop = false; runMC(d); }
  if (d.type === 'predict') { self.postMessage({ type: 'predict', res: d.stages.map(a => buildModels(a)) }); }
  if (d.type === 'behavior') { self.postMessage({ type: 'behavior', res: behaviorMetrics(d.params, GAMES[d.game].stages[d.stage], [1, 2], 8) }); }
  if (d.type === 'fit') { const res = fitBehavior(d.params, GAMES[d.game].stages[d.stage], d.obs, (pr) => self.postMessage({ type: 'fitprog', evals: pr.evals, m: pr.m, pp: { jetU: pr.pp.jetU, jetD: pr.pp.jetD, ti: pr.pp.ti, U: pr.pp.U } })); self.postMessage({ type: 'fit', res }); }
  if (d.type === 'report') { self.postMessage({ type: 'report', res: trendReport(d.history) }); }
  if (d.type === 'explore') { self.postMessage({ type: 'explore', res: exploreBatch(d.job) }); }
  if (d.type === 'verify') { self.postMessage({ type: 'verify', id: d.id, res: verifyConfig(d.job) }); }
  if (d.type === 'memoria') { const res = memoriaDeMezcla(stageParamsFor(d), d.params, { tiempos: d.tiempos, R: d.R, onProg: (i, n) => { if (i % 3 === 0 || i === n) self.postMessage({ type: 'memprog', i, n }); } }); self.postMessage({ type: 'memoria', res }); }
  if (d.type === 'perfil') { const st = GAMES[d.game].stages[d.stage || 0]; const col = d.soloColor ? (k) => k < 28 : () => true; self.postMessage({ type: 'perfil', res: perfilSimulado(d.params, st, { semillas: [1, 2], coloreadas: col }) }); }
  if (d.type === 'ajustePerfil') { const st = GAMES[d.game].stages[d.stage || 0]; const col = d.soloColor ? (k) => k < 28 : () => true; self.postMessage({ type: 'ajustePerfil', res: ajustarPerfil(d.params, st, d.objetivo, { coloreadas: col, evaluaciones: d.evaluaciones || 60, onProg: (i, n, mejor) => self.postMessage({ type: 'pfprog', i, n, d: mejor.d }) }) }); }
  if (d.type === 'chaos') { const g = GAMES[d.game]; self.postMessage({ type: 'chaos', res: sensitivity(g, d.params, d.seed, d.delta) }); }
};

// etapa principal del juego con su máquina; los parámetros se combinan como en la simulación normal
function stageParamsFor(d) { return GAMES[d.game].stages[d.stage || 0]; }

function runMC({ game: gid, params, seed0, n, real, minHits, tag, envList }) {
  const g = GAMES[gid], st0 = g.stages[0], N0 = st0.balls.length, k0 = st0.draw;
  const p = Object.assign({}, DEFAULT_PARAMS, params);
  const realSets = (real || []).map(r => ({ id: r.id, fecha: r.fecha, sorteo: r.sorteo, s0: new Set(r.stages[0]), s1: r.stages[1] ? r.stages[1][0] : null }));
  const freq = g.stages.map(s => new Array(s.balls.length).fill(0));
  const loadHist = new Array(N0).fill(0), y0Drawn = [], y0All = [], firstLoad = new Array(N0).fill(0);
  const hitDist = new Array(k0 + 1).fill(0); // mejor coincidencia de cada simulación con algún sorteo real
  let complete = 0;
  const t0 = Date.now();
  for (let i = 0; i < n && !stop; i++) {
    const seed = (seed0 + i) >>> 0;
    // con envList, cada simulación usa la temperatura y presión de un sorteo real (rotando)
    const pe = envList && envList.length ? Object.assign({}, p, envList[i % envList.length]) : p;
    const res = runDraw(g, [pe], seed);
    const ok = res.every((s, si) => s.length === g.stages[si].draw);
    if (ok) complete++;
    res.forEach((s, si) => s.forEach(b => freq[si][b.key]++));
    const s0 = res[0];
    s0.forEach((b, idx) => { loadHist[b.load]++; y0Drawn.push(b.y0); if (idx === 0) firstLoad[b.load]++; });
    const init = s0.init; if (init) for (const v of init.y) y0All.push(v / 1000);
    // coincidencias con la realidad
    let best = 0; const matches = [];
    if (ok && realSets.length) {
      const keys = s0.map(b => b.key), sup = res[1] ? res[1][0].key : null;
      for (const r of realSets) {
        let h = 0; for (const k of keys) if (r.s0.has(k)) h++;
        if (h > best) best = h;
        if (h >= minHits) matches.push({ drawId: r.id, fecha: r.fecha, sorteo: r.sorteo, hits: h, super: sup !== null && r.s1 !== null ? sup === r.s1 : null });
      }
      hitDist[best]++;
    }
    const msg = { type: 'prog', i: i + 1, n, ms: Date.now() - t0, last: res.map(s => s.map(b => b.key)) };
    if (matches.length) {
      matches.sort((a, b) => b.hits - a.hits || (b.super ? 1 : 0) - (a.super ? 1 : 0));
      msg.case = {
        id: `${gid}-${seed}-${Date.now().toString(36)}`, creado: new Date().toISOString(), tag, seed, params: pe, ambiente: envList && envList.length ? envList[i % envList.length] : null,
        stages: res.map(s => s.map(b => b.key)), tiempos: res.map(s => s.map(b => +b.t.toFixed(2))),
        carga: s0.map(b => b.load), y0: s0.map(b => +b.y0.toFixed(4)), r0: s0.map(b => +b.r0.toFixed(4)),
        init: s0.init, matches: matches.slice(0, 10), best: matches[0].hits,
      };
    }
    self.postMessage(msg);
  }
  // histograma de altura de reposo (cm desde el fondo)
  const sp0 = stageParams(p, st0), bins = 12, lo = -chamberTop(sp0), hi = 0.05, w = (hi - lo) / bins;
  const hist = (arr) => { const h = new Array(bins).fill(0); for (const v of arr) { const b = Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / w))); h[b]++; } return h; };
  self.postMessage({
    type: 'done', complete, n, freq, hitDist,
    influence: { loadHist, firstLoad, y0Drawn: hist(y0Drawn), y0All: hist(y0All), binLo: lo, binW: w, drawnCount: y0Drawn.length, allCount: y0All.length },
    stopped: stop,
  });
}
