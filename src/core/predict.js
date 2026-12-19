// Modelos probabilísticos de predicción por balota.
//
//  A · Previo (antes de simular): Dirichlet-multinomial sobre el histórico con prior uniforme de fuerza α,
//      multiplicado por un factor físico exp(s · Δm_i) si hay masas por balota y sensibilidad medida.
//  B · Simulación (afinar): propensiones medidas en sorteos simulados con la física 3D.
//  C · Conjunto (conjugación): prior Dirichlet construido con la simulación (τ sorteos equivalentes)
//      actualizado con los conteos reales. τ se elige maximizando la puntuación predictiva walk-forward.
//
// Las propensiones w_i se convierten en probabilidades de inclusión π_i (suman k) muestreando
// extracciones sucesivas sin reemplazo proporcionales a w (como una máquina que favorece balotas).
// Todo modelo se evalúa contra el azar uniforme con puntuación logarítmica fuera de muestra.

import { comb } from './games.js';

export function inclusionProbs(w, k, samples = 20000, seed = 7) {
  const n = w.length, inc = new Float64Array(n);
  let s = seed >>> 0; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const W = Array.from(w), tot0 = W.reduce((a, b) => a + b, 0);
  for (let t = 0; t < samples; t++) {
    const used = new Uint8Array(n); let tot = tot0;
    for (let j = 0; j < k; j++) {
      let x = r() * tot, i = 0;
      for (; i < n; i++) { if (used[i]) continue; x -= W[i]; if (x <= 0) break; }
      if (i >= n) { i = n - 1; while (used[i]) i--; }
      used[i] = 1; tot -= W[i]; inc[i]++;
    }
  }
  return Array.from(inc, v => v / samples);
}

function counts(draws, n) { const c = new Array(n).fill(0); for (const d of draws) for (const k of d) c[k]++; return c; }

// Propensiones de cada modelo (sin normalizar a k)
export function weightsPrior(draws, n, k, { alpha = 50, massOffsets = null, keys = null, sens = 0 } = {}) {
  // α = sorteos equivalentes del prior uniforme: pseudo-conteo α·k/n por balota
  const c = counts(draws, n), a0 = alpha * k / n;
  return c.map((v, i) => {
    let w = v + a0;
    if (massOffsets && sens) { const off = massOffsets[keys ? keys[i] : i] || 0; w *= Math.exp(sens * off); }
    return w;
  });
}
export function weightsSim(simFreq) { return simFreq.map(v => v + 1); }
export function weightsJoint(draws, n, k, simFreq, tau) {
  const c = counts(draws, n), S = simFreq.reduce((a, b) => a + b, 0) || 1;
  return c.map((v, i) => v + tau * k * (simFreq[i] + 1e-9) / S);
}

// Puntuación walk-forward: media de Σ_{i∈sorteo} log2(π_i / (k/n)) por sorteo. 0 = igual que el azar.
export function walkForwardScore(draws, n, k, makeWeights, { warmup = 20, samples = 4000 } = {}) {
  let tot = 0, T = 0; const per = [];
  for (let t = warmup; t < draws.length; t++) {
    const pi = inclusionProbs(makeWeights(draws.slice(0, t)), k, samples, t);
    let s = 0; for (const key of draws[t]) s += Math.log2(Math.max(1e-9, pi[key]) / (k / n));
    tot += s; T++; per.push(s);
  }
  const mean = T ? tot / T : 0;
  const sd = T > 1 ? Math.sqrt(per.reduce((a, b) => a + (b - mean) ** 2, 0) / (T - 1)) : 0;
  return { bits: mean, se: T ? sd / Math.sqrt(T) : 0, tests: T };
}

// Construye los tres modelos para una etapa
export function buildModels({ draws, n, k, simFreq = null, alpha = 50, massOffsets = null, keys = null, sens = 0, taus = [5, 20, 50, 150, 500], evaluate = true }) {
  const out = {};
  const wA = weightsPrior(draws, n, k, { alpha, massOffsets, keys, sens });
  out.previo = { name: 'Previo · histórico + física', weights: wA, pi: inclusionProbs(wA, k) };
  if (evaluate && draws.length > 25) out.previo.score = walkForwardScore(draws, n, k, h => weightsPrior(h, n, k, { alpha, massOffsets, keys, sens }));
  if (simFreq) {
    const wB = weightsSim(simFreq);
    out.simulacion = { name: 'Simulación física', weights: wB, pi: inclusionProbs(wB, k) };
    if (evaluate && draws.length > 25) out.simulacion.score = walkForwardScore(draws, n, k, () => wB);
    // τ óptimo por puntuación fuera de muestra
    let best = { tau: taus[1], score: null };
    if (evaluate && draws.length > 25) for (const tau of taus) { const sc = walkForwardScore(draws, n, k, h => weightsJoint(h, n, k, simFreq, tau), { samples: 2500 }); if (!best.score || sc.bits > best.score.bits) best = { tau, score: sc }; }
    const wC = weightsJoint(draws, n, k, simFreq, best.tau);
    out.conjunto = { name: `Conjunto · simulación como prior (τ = ${best.tau}) + histórico`, weights: wC, pi: inclusionProbs(wC, k), tau: best.tau };
    if (best.score) out.conjunto.score = walkForwardScore(draws, n, k, h => weightsJoint(h, n, k, simFreq, best.tau));
  }
  // probabilidad de la combinación más probable frente a una cualquiera
  const uni = 1 / comb(n, k);
  for (const m of Object.values(out)) {
    const top = m.pi.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, k).map(x => x[1]);
    m.top = top;
    m.topComboProb = comboProb(m.weights, top, 3000);
    m.vsUniform = m.topComboProb / uni;
  }
  return out;
}

// Probabilidad exacta de sacar un conjunto dado (en cualquier orden) bajo extracción sucesiva por pesos,
// estimada promediando órdenes aleatorios (k! órdenes, se muestrean).
export function comboProb(w, set, samples = 2000) {
  const tot0 = w.reduce((a, b) => a + b, 0), k = set.length; let f = 1; for (let i = 2; i <= k; i++) f *= i;
  let s = 11, acc = 0; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const exact = k <= 6; const perms = exact ? permutations(set) : null;
  const iter = exact ? perms.length : samples;
  for (let t = 0; t < iter; t++) {
    const ord = exact ? perms[t] : shuffle(set, r);
    let p = 1, tot = tot0; for (const i of ord) { p *= w[i] / tot; tot -= w[i]; }
    acc += p;
  }
  return exact ? acc : acc / samples * f;
}
function shuffle(a, r) { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
function permutations(a) { if (a.length <= 1) return [a]; const out = []; a.forEach((x, i) => { for (const p of permutations([...a.slice(0, i), ...a.slice(i + 1)])) out.push([x, ...p]); }); return out; }
