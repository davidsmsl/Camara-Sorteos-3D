// Estadística de sorteos: frecuencias, intervalos, pruebas de uniformidad e independencia,
// pesos por color y número (ColorLoto), estimación inversa de masa y backtesting walk-forward.
import { comb } from './games.js';

export function lnGamma(z) {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  z -= 1; let x = c[0]; for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
// Q(a,x): función gamma incompleta superior regularizada
export function gammq(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let s = 1 / a, d = s, ap = a;
    for (let n = 0; n < 2000; n++) { ap++; d *= x / ap; s += d; if (Math.abs(d) < Math.abs(s) * 1e-14) break; }
    return Math.max(0, 1 - s * Math.exp(-x + a * Math.log(x) - lnGamma(a)));
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 2000; i++) {
    const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.min(1, Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h);
}
export const chi2p = (chi, df) => gammq(df / 2, chi / 2);
// p bilateral de una normal estándar
export function normP(z) { return erfc(Math.abs(z) / Math.SQRT2); }
function erfc(x) { const t = 1 / (1 + 0.5 * x); return t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886187 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); }
// Intervalo de Wilson al 95 %
export function wilson(k, n, z = 1.96) {
  if (n === 0) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - w) / d, (c + w) / d];
}

// draws: [[key,...], ...] de una etapa; n: nº de balotas; k: extraídas por sorteo
export function frequencies(draws, n) {
  const f = new Array(n).fill(0);
  for (const d of draws) for (const key of d) if (key >= 0 && key < n) f[key]++;
  return f;
}

// Análisis general de una etapa
export function analyzeStage(draws, n, k) {
  const D = draws.length, f = frequencies(draws, n), pExp = k / n, eB = D * pExp;
  let chi = 0; for (const o of f) chi += (o - eB) ** 2 / (eB || 1);
  // Corrección por extracción sin reemplazo: Var(conteo) = D·p(1−p)·... el estadístico χ² se escala por (n−1)/(n−k)
  const chiAdj = chi * (n - 1) / (n - k || 1);
  const balls = f.map((c, key) => {
    const [lo, hi] = wilson(c, D);
    return { key, count: c, rate: D ? c / D : 0, ratio: D ? (c / D) / pExp : 0, lo: lo / pExp, hi: hi / pExp, z: D ? (c - eB) / Math.sqrt(eB * (1 - pExp)) : 0 };
  });
  // Rezago: sorteos desde la última aparición
  const gap = new Array(n).fill(D);
  for (let i = D - 1; i >= 0; i--) for (const key of draws[i]) if (gap[key] === D) gap[key] = D - 1 - i;
  // Solapamiento entre sorteos consecutivos frente a lo esperado (k²/n)
  let ov = 0; for (let i = 1; i < D; i++) { const s = new Set(draws[i - 1]); ov += draws[i].filter(x => s.has(x)).length; }
  const ovMean = D > 1 ? ov / (D - 1) : 0, ovExp = k * k / n;
  const ovVar = k * (k / n) * ((n - k) / n) * ((n - k) / (n - 1)); // hipergeométrica
  const ovZ = D > 1 ? (ovMean - ovExp) / Math.sqrt(ovVar / (D - 1)) : 0;
  // Pares más frecuentes
  const pairs = new Map();
  for (const d of draws) { const s = [...d].sort((a, b) => a - b); for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) { const key = s[i] * 1000 + s[j]; pairs.set(key, (pairs.get(key) || 0) + 1); } }
  const pairExp = D * (k * (k - 1)) / (n * (n - 1));
  const topPairs = [...pairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key, c]) => ({ a: Math.floor(key / 1000), b: key % 1000, count: c, exp: pairExp }));
  return {
    D, n, k, freq: f, expected: eB, chi: chiAdj, df: n - 1, p: chi2p(chiAdj, n - 1), balls, gap,
    overlap: { mean: ovMean, expected: ovExp, z: ovZ, p: normP(ovZ) }, topPairs, pairExp,
  };
}

// ColorLoto: pesos por color y por número, independencia color×número
export function colorlotoWeights(draws) {
  const D = draws.length, col = new Array(6).fill(0), num = new Array(7).fill(0), tab = Array.from({ length: 6 }, () => new Array(7).fill(0));
  const distinctC = new Array(7).fill(0), distinctN = new Array(8).fill(0);
  for (const d of draws) {
    for (const key of d) { const c = Math.floor(key / 7), n = key % 7; col[c]++; num[n]++; tab[c][n]++; }
    distinctC[new Set(d.map(x => Math.floor(x / 7))).size]++;
    distinctN[new Set(d.map(x => x % 7)).size]++;
  }
  const T = D * 6;
  // Cada color tiene 7/42 de las balotas → esperado D·6·(1/6) = D; cada número 6/42 → D·6/7
  const mk = (arr, share) => arr.map((c, i) => {
    const e = T * share, sd = Math.sqrt(T * share * (1 - share) * (42 - 6) / (42 - 1));
    const [lo, hi] = wilson(c, T);
    return { i, count: c, expected: e, ratio: e ? c / e : 0, lo: lo / share, hi: hi / share, z: sd ? (c - e) / sd : 0 };
  });
  const colors = mk(col, 1 / 6), numbers = mk(num, 1 / 7);
  let chiC = 0; for (const c of colors) chiC += (c.count - c.expected) ** 2 / (c.expected || 1);
  let chiN = 0; for (const c of numbers) chiN += (c.count - c.expected) ** 2 / (c.expected || 1);
  const adj = (42 - 1) / (42 - 6);
  // independencia color × número (tabla de contingencia 6×7, gl = 30)
  let chiI = 0;
  for (let c = 0; c < 6; c++) for (let n = 0; n < 7; n++) { const e = col[c] * num[n] / (T || 1); if (e > 0) chiI += (tab[c][n] - e) ** 2 / e; }
  return {
    D, colors, numbers, table: tab,
    colorTest: { chi: chiC * adj, df: 5, p: chi2p(chiC * adj, 5) },
    numberTest: { chi: chiN * adj, df: 6, p: chi2p(chiN * adj, 6) },
    independence: { chi: chiI, df: 30, p: chi2p(chiI, 30) },
    distinctColors: distinctC, distinctNumbers: distinctN,
  };
}

// Distribución de nº de colores / números distintos por sorteo bajo azar puro (exacta por enumeración Monte Carlo)
let _ref = null;
export function colorlotoReference(M = 200000) {
  if (_ref) return _ref;
  const r = Math.random, c = new Array(7).fill(0), n = new Array(8).fill(0), a = [...Array(42).keys()];
  for (let k = 0; k < M; k++) {
    for (let i = 0; i < 6; i++) { const j = i + Math.floor(r() * (42 - i)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    const s = a.slice(0, 6); c[new Set(s.map(x => Math.floor(x / 7))).size]++; n[new Set(s.map(x => x % 7)).size]++;
  }
  _ref = { colors: c.map(v => v / M), numbers: n.map(v => v / M) };
  return _ref;
}

// Estimación inversa de masa: dado el cociente observado/esperado y la sensibilidad k (Δcociente por +1 % de masa),
// la desviación de masa compatible es (cociente − 1)/k. Se reduce hacia 0 según su incertidumbre (encogimiento).
export function massFromRatios(items, sens) {
  return items.map(it => {
    const raw = sens ? (it.ratio - 1) / sens : 0;
    const se = sens ? ((it.hi - it.lo) / 3.92) / Math.abs(sens) : Infinity;
    const shrink = isFinite(se) ? (raw * raw) / (raw * raw + se * se) : 0;
    return { i: it.i, raw, se, shrunk: raw * shrink, significant: Math.abs(it.z) > 1.96 };
  });
}

// Compara dos conjuntos de frecuencias (real vs simulado): χ² de homogeneidad 2×n
export function homogeneity(fa, fb) {
  const A = fa.reduce((a, b) => a + b, 0), B = fb.reduce((a, b) => a + b, 0), T = A + B;
  let chi = 0, df = 0;
  for (let i = 0; i < fa.length; i++) {
    const t = fa[i] + fb[i]; if (!t) continue; df++;
    const ea = t * A / T, eb = t * B / T; chi += (fa[i] - ea) ** 2 / ea + (fb[i] - eb) ** 2 / eb;
  }
  df = Math.max(1, df - 1);
  return { chi, df, p: chi2p(chi, df) };
}

// --- Backtesting walk-forward ---
// Para cada sorteo t ≥ ventana, la estrategia ve solo los sorteos anteriores y elige k balotas.
// Se cuentan aciertos y se comparan con la media hipergeométrica k²/n.
export const STRATEGIES = {
  calientes: { name: 'Calientes (más frecuentes en la ventana)', pick: (hist, n, k) => rank(frequencies(hist, n), k, -1) },
  frias: { name: 'Frías (menos frecuentes en la ventana)', pick: (hist, n, k) => rank(frequencies(hist, n), k, 1) },
  rezagadas: { name: 'Más rezagadas (más sorteos sin salir)', pick: (hist, n, k) => { const g = new Array(n).fill(hist.length); for (let i = hist.length - 1; i >= 0; i--) for (const x of hist[i]) if (g[x] === hist.length) g[x] = hist.length - 1 - i; return rank(g, k, -1); } },
  repetir: { name: 'Repetir el sorteo anterior', pick: (hist) => hist.length ? [...hist[hist.length - 1]] : [] },
  aleatoria: { name: 'Aleatoria (línea base)', pick: (hist, n, k, r) => sample(n, k, r) },
};
function rank(arr, k, dir) { return arr.map((v, i) => [v, i]).sort((a, b) => dir * (a[0] - b[0]) || a[1] - b[1]).slice(0, k).map(x => x[1]); }
function sample(n, k, r) { const a = [...Array(n).keys()]; for (let i = 0; i < k; i++) { const j = i + Math.floor(r() * (n - i)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, k); }

export function backtest(draws, n, k, strategyId, window = 50, customPick = null, seed = 1) {
  let s = seed >>> 0; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const pick = customPick || STRATEGIES[strategyId].pick;
  const hits = [], dist = new Array(k + 1).fill(0);
  for (let t = Math.min(window, draws.length - 1); t < draws.length; t++) {
    const hist = draws.slice(Math.max(0, t - window), t);
    if (!hist.length) continue;
    const ticket = new Set(pick(hist, n, k, r));
    const h = draws[t].filter(x => ticket.has(x)).length; hits.push(h); dist[h]++;
  }
  const T = hits.length, mean = T ? hits.reduce((a, b) => a + b, 0) / T : 0, exp = k * k / n;
  const varH = k * (k / n) * ((n - k) / n) * ((n - k) / (n - 1));
  const z = T ? (mean - exp) / Math.sqrt(varH / T) : 0;
  return { strategy: strategyId, tests: T, mean, expected: exp, z, p: normP(z), dist, distExp: hypergeomDist(n, k, k).map(x => x * T) };
}
export function hypergeomDist(N, K, n) { const out = []; for (let h = 0; h <= n; h++) out.push(comb(K, h) * comb(N - K, n - h) / comb(N, n)); return out; }

// ¿Dependen los resultados del ambiente del día? entries: [{stage:[keys], env:{tempC, presKPa}}]
// Prueba 1: frecuencias por balota en tercios de temperatura (y de presión), χ² de homogeneidad.
// Prueba 2: correlación de la suma de cada sorteo con la temperatura y con la presión.
export function envTests(entries, n, k, colorBuckets = null) {
  const out = { sorteos_con_ambiente: entries.length };
  if (entries.length < 30) { out.nota = 'Hacen falta al menos 30 sorteos con ambiente.'; return out; }
  for (const [var_, key] of [['temperatura', 'tempC'], ['presion', 'presKPa']]) {
    const vals = entries.map(e => e.env[key]).filter(v => typeof v === 'number');
    if (vals.length < 30) continue;
    const sorted = [...vals].sort((a, b) => a - b), q1 = sorted[Math.floor(sorted.length / 3)], q2 = sorted[Math.floor(2 * sorted.length / 3)];
    const groups = [[], [], []];
    for (const e of entries) { const v = e.env[key]; if (typeof v !== 'number') continue; groups[v < q1 ? 0 : v < q2 ? 1 : 2].push(e.stage); }
    // si un tercil queda vacío (valores repetidos), se usan dos grupos por la mediana
    const gs = groups.filter(g => g.length >= 5);
    const tabFor = (map, m) => gs.map(g => { const f = new Array(m).fill(0); for (const d of g) for (const x of d) f[map(x)]++; return f; });
    const contingency = (tab) => { const rows = tab.map(r => r.reduce((a, b) => a + b, 0)), cols = tab[0].map((_, j) => tab.reduce((a, r) => a + r[j], 0)), T = rows.reduce((a, b) => a + b, 0); let chi = 0, df = (tab.length - 1) * (cols.filter(c => c > 0).length - 1); tab.forEach((r, i) => r.forEach((o, j) => { const e = rows[i] * cols[j] / T; if (e > 0) chi += (o - e) ** 2 / e; })); return { chi: +chi.toFixed(2), gl: df, p: +chi2p(chi, Math.max(1, df)).toFixed(4) }; };
    const res = { cortes: [q1, q2], grupos: gs.map(g => g.length), balotas: gs.length > 1 ? contingency(tabFor(x => x, n)) : null };
    if (colorBuckets) res.colores = gs.length > 1 ? contingency(tabFor(x => Math.floor(x / 7), 6)) : null;
    // correlación suma ~ variable
    const xs = [], ys = [];
    for (const e of entries) { const v = e.env[key]; if (typeof v !== 'number') continue; xs.push(v); ys.push(e.stage.reduce((a, b) => a + b + 1, 0)); }
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    const r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0, z = r * Math.sqrt((xs.length - 2) / Math.max(1e-12, 1 - r * r));
    res.correlacion_suma = { r: +r.toFixed(4), p: +normP(z).toFixed(4), n: xs.length };
    res.rango = [sorted[0], sorted[sorted.length - 1]];
    out[var_] = res;
  }
  return out;
}
