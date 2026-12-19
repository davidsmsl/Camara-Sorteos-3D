// Inferencia secuencial "válida en cualquier momento" (e-valores / martingalas de prueba).
//
// Idea: se apuesta, sorteo a sorteo, contra la hipótesis de azar puro. Antes de cada sorteo el modelo reparte
// su "dinero" entre todas las combinaciones según sus probabilidades; si sale la combinación S, el capital se
// multiplica por P_modelo(S) / P_azar(S). Bajo azar el valor esperado de ese factor es exactamente 1, así que el
// capital acumulado (e-valor) solo crece de forma sostenida si el modelo de verdad anticipa algo.
// Desigualdad de Ville: la probabilidad de que el capital llegue alguna vez a 1/α bajo azar es ≤ α.
// Por eso se puede mirar después de cada sorteo sin inflar los falsos positivos (a diferencia de repetir pruebas χ²).
//   e ≥ 20  → evidencia contra el azar al 5 %      e ≥ 100 → evidencia fuerte (1 %)
import { comb } from './games.js';
import { weightsPrior, comboProb, inclusionProbs } from './predict.js';
import { hypergeomDist, STRATEGIES, chi2p } from './stats.js';

export const UMBRAL_E = 20;

// Factor de apuesta de un modelo de pesos (extracción sucesiva proporcional a w) para el sorteo S
export function factorModelo(w, S, n, k) { return comboProb(w, S) * comb(n, k); }

// Factor de apuesta para una estrategia que elige k balotas: distribución de aciertos inclinada hacia más aciertos.
// q(h) = p(h)·e^{θh}/M(θ)  ⇒  factor = e^{θh}/M(θ); con θ fijo de antemano su media bajo azar es 1.
export function factorAciertos(h, n, k, theta = 0.5) {
  const p = hypergeomDist(n, k, k); let M = 0; for (let i = 0; i <= k; i++) M += p[i] * Math.exp(theta * i);
  return Math.exp(theta * h) / M;
}

// e-proceso del modelo bayesiano de la app (mezcla de α = 10, 50, 200; el promedio de e-procesos es un e-proceso)
export function eProcesoBayes(draws, n, k, { alfas = [10, 50, 200], inicio = 30, cada = 1 } = {}) {
  const logE = alfas.map(() => 0); let maxLog = 0; const tray = [];
  for (let t = inicio; t < draws.length; t++) {
    const hist = draws.slice(0, t);
    alfas.forEach((a, i) => { logE[i] += Math.log(factorModelo(weightsPrior(hist, n, k, { alpha: a }), draws[t], n, k)); });
    const m = Math.max(...logE), mix = m + Math.log(logE.reduce((s, v) => s + Math.exp(v - m), 0) / alfas.length);
    if (mix > maxLog) maxLog = mix;
    if ((t - inicio) % cada === 0 || t === draws.length - 1) tray.push([t, +mix.toFixed(4)]);
  }
  const fin = tray.length ? tray[tray.length - 1][1] : 0;
  return { sorteos: Math.max(0, draws.length - inicio), e: Math.exp(fin), eMax: Math.exp(maxLog), pSiempre: Math.min(1, Math.exp(-maxLog)), tray };
}

// e-proceso de una lista de aciertos (estrategias o simulaciones contra su sorteo)
export function eProcesoAciertos(hits, n, k, theta = 0.5) {
  let logE = 0, maxLog = 0;
  for (const h of hits) { logE += Math.log(factorAciertos(h, n, k, theta)); if (logE > maxLog) maxLog = logE; }
  return { n: hits.length, e: Math.exp(logE), eMax: Math.exp(maxLog), pSiempre: Math.min(1, Math.exp(-maxLog)) };
}

// Bondad de ajuste de la distribución de aciertos (simulaciones del bucle) a la hipergeométrica del azar
export function ajusteAlAzar(byHits, n, k) {
  const N = byHits.reduce((a, b) => a + (b || 0), 0); if (!N) return null;
  const p = hypergeomDist(n, k, k), obs = [], esp = [];
  for (let h = 0; h <= k; h++) { obs.push(byHits[h] || 0); esp.push(N * p[h]); }
  // se agrupan las clases altas (muy raras) hasta que la esperada sea ≥ 5
  while (esp.length > 2 && esp[esp.length - 1] < 5) { const o = obs.pop(), e = esp.pop(); obs[obs.length - 1] += o; esp[esp.length - 1] += e; }
  let chi = 0; obs.forEach((x, i) => { chi += (x - esp[i]) ** 2 / esp[i]; });
  const gl = obs.length - 1;
  const media = byHits.reduce((a, c, h) => a + (c || 0) * h, 0) / N, mu = k * k / n;
  const sd = Math.sqrt(k * (k / n) * ((n - k) / n) * ((n - k) / (n - 1)));
  return { N, chi, gl, p: chi2p(chi, gl), media, azar: mu, z: (media - mu) / (sd / Math.sqrt(N)) };
}

/* ----------- Pre-registro de predicciones ----------- */
// Antes de cada sorteo se guarda lo que dice cada modelo (con huella SHA-256 calculada por la app).
// Cuando el sorteo sale, se califica. Solo cuenta lo que quedó registrado ANTES: no hay forma de acomodar a posteriori.
export const MODELOS_PRE = [
  { id: 'bayes', nombre: 'Bayesiano (α = 50)' },
  { id: 'calientes', nombre: 'Calientes (últimos 50)' },
  { id: 'frias', nombre: 'Frías (últimos 50)' },
  { id: 'rezagadas', nombre: 'Rezagadas' },
  { id: 'repetir', nombre: 'Repetir el anterior' },
];
export function prediccion(g, draws, n, k, { siguiente, basadoEn, fecha } = {}) {
  const D = draws.map(d => d.stages[0]), ult = D.slice(-50);
  const w = weightsPrior(D, n, k, { alpha: 50 });
  const pi = inclusionProbs(w, k, 8000, D.length + 1);
  const top = pi.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, k).map(x => x[1]).sort((a, b) => a - b);
  const modelos = {
    bayes: { top, pesos: w.map(v => +v.toFixed(4)) },
    calientes: { top: STRATEGIES.calientes.pick(ult, n, k).sort((a, b) => a - b) },
    frias: { top: STRATEGIES.frias.pick(ult, n, k).sort((a, b) => a - b) },
    rezagadas: { top: STRATEGIES.rezagadas.pick(D, n, k).sort((a, b) => a - b) },
    repetir: { top: [...(D[D.length - 1] || [])].sort((a, b) => a - b) },
  };
  return { juego: g, sorteo: siguiente, basadoEn, fechaPrevista: fecha || null, creado: new Date().toISOString(), modelos };
}
export const textoCanonico = (p) => JSON.stringify({ juego: p.juego, sorteo: p.sorteo, basadoEn: p.basadoEn, creado: p.creado, modelos: p.modelos });

// Califica los registros cuyo sorteo ya salió. Devuelve resumen por modelo con e-valores acumulados.
export function calificar(registros, history, n, k) {
  const porNumero = new Map(history.map(d => [d.sorteo, d]));
  for (const r of registros) {
    if (r.resultado) continue;
    const d = porNumero.get(r.sorteo); if (!d) continue;
    const real = d.stages[0], set = new Set(real);
    r.resultado = { fecha: d.fecha, real, aciertos: {}, factor: {} };
    for (const m of MODELOS_PRE) {
      const mm = r.modelos[m.id]; if (!mm) continue;
      const h = mm.top.filter(x => set.has(x)).length;
      r.resultado.aciertos[m.id] = h;
      r.resultado.factor[m.id] = m.id === 'bayes' && mm.pesos ? factorModelo(mm.pesos, real, n, k) : factorAciertos(h, n, k);
    }
  }
  const evaluados = registros.filter(r => r.resultado);
  const resumen = MODELOS_PRE.map(m => {
    const L = evaluados.filter(r => r.resultado.aciertos[m.id] != null);
    let logE = 0, maxLog = 0, tot = 0; for (const r of L) { logE += Math.log(r.resultado.factor[m.id]); maxLog = Math.max(maxLog, logE); tot += r.resultado.aciertos[m.id]; }
    return { id: m.id, nombre: m.nombre, sorteos: L.length, aciertos: tot, media: L.length ? tot / L.length : null, azar: k * k / n, e: Math.exp(logE), eMax: Math.exp(maxLog) };
  });
  // e-valor combinado (promedio de los modelos: sigue siendo válido sin corrección adicional)
  const comb_ = resumen.filter(x => x.sorteos).map(x => x.e);
  return { evaluados: evaluados.length, pendientes: registros.length - evaluados.length, resumen, eCombinado: comb_.length ? comb_.reduce((a, b) => a + b, 0) / comb_.length : 1 };
}
