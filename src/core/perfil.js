// Perfil de alturas "como lo ve la cámara": se simula el sorteo y, cada cierto tiempo, se dibuja la máquina
// vista de frente con la cámara un poco elevada (como en la transmisión), con las balotas que tapan a las de atrás.
// Se cuentan los píxeles visibles de las balotas de color y se reparten por altura. Es la misma medida que se
// hace sobre el video cuadro a cuadro, así que se pueden comparar directamente.
import { createSim, stageParams } from './physics3d.js';

export const BANDAS = { desde: -0.1, paso: 0.05, n: 22 };

// estadísticas de una distribución de píxeles por altura (h = fracción de la altura interior)
export function resumenPerfil(hist) { // hist: [{h, w}]
  const tot = hist.reduce((a, b) => a + b.w, 0); if (!tot) return null;
  const L = hist.slice().sort((a, b) => a.h - b.h);
  const media = L.reduce((a, b) => a + b.h * b.w, 0) / tot;
  const q = (f) => { let acc = 0; for (const b of L) { acc += b.w; if (acc >= f * tot) return b.h; } return L[L.length - 1].h; };
  const bandas = new Array(BANDAS.n).fill(0);
  for (const b of L) { const i = Math.floor((b.h - BANDAS.desde) / BANDAS.paso); if (i >= 0 && i < BANDAS.n) bandas[i] += b.w / tot; }
  return { media, p50: q(0.5), p90: q(0.9), p95: q(0.95), p98: q(0.98), bandas };
}

// Distancia entre dos perfiles: diferencia de bandas (L1) + diferencias de media y p98
export function distanciaPerfil(a, b) {
  let l1 = 0; for (let i = 0; i < BANDAS.n; i++) l1 += Math.abs((a.bandas[i] || 0) - (b.bandas[i] || 0));
  return l1 + 2 * Math.abs(a.media - b.media) + Math.abs(a.p98 - b.p98);
}

/**
 * Simula y devuelve el perfil visto por la cámara.
 * coloreadas(key) → true si la balota cuenta (en ColorLoto, las de color: amarillo, azul, rojo, verde).
 * Ventana: desde que se enciende el aire (+0,3 s) hasta la última extracción, cada dtMuestra.
 */
export function perfilSimulado(params, stage, { semillas = [1, 2], dtMuestra = 0.2, elevacion = 12, coloreadas = (k) => true, pxBalota = 24, maxSeg = 45 } = {}) {
  const p = stageParams(params, stage), Rb = p.Rb, cyl = p.chamber === 'cilindro';
  const th = elevacion * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
  const sc = pxBalota / (2 * Rb);                            // píxeles por metro
  const Hh = cyl ? p.Hc / 2 : p.Rc, Rc = p.Rc;
  const vFF = (-Hh * ct - Rc * st) * sc;                     // borde delantero del piso, en la imagen
  const Himg = 2 * Hh * ct * sc;                             // altura interior proyectada
  const W = Math.ceil(2 * Rc * sc) + 8, Hpx = Math.ceil((2 * Hh * ct + 2 * Rc * st) * sc) + 8;
  const x0 = Rc * sc + 4, yTop = (Hh * ct + Rc * st) * sc + 4; // origen de la imagen
  const buf = new Int16Array(W * Hpx), rpx = Rb * sc, r2 = rpx * rpx;
  const filas = new Float64Array(Hpx); let cuadros = 0;
  const tiempos = [];
  for (const sd of semillas) {
    const S = createSim(p, stage, sd);
    const tR = p.tubeR, ym = S.p ? (Hh - p.tubeDepth * 2 * Hh) : 0;
    let tNext = null, ultimas = 0;
    while (!S.done) {
      S.step(p.dt);
      if (S.t > S.tAir + maxSeg) break;                     // si ninguna balota llega al tubo, no se espera más
      const on = S.t >= S.tAir + 0.3;
      if (!on) continue;
      if (tNext === null) tNext = S.t;
      if (S.drawn.length > ultimas) { ultimas = S.drawn.length; tiempos.push(S.drawn[S.drawn.length - 1].t - S.tAir); }
      if (S.drawn.length >= stage.draw) break;
      if (S.t < tNext) continue;
      tNext += dtMuestra; cuadros++;
      // dibujo: de atrás hacia adelante (profundidad = y·sen + z·cos)
      buf.fill(-1);
      const idx = [];
      for (let i = 0; i < S.N; i++) {
        if (S.alive[i] !== 1) continue;
        const rc = Math.hypot(S.x[i], S.z[i]);
        if (rc < tR && S.y[i] > ym - Rb) continue;            // dentro del tubo: no cuenta
        idx.push(i);
      }
      idx.sort((a, b) => (S.y[a] * st + S.z[a] * ct) - (S.y[b] * st + S.z[b] * ct));
      for (const i of idx) {
        const cx = x0 + S.x[i] * sc, cy = yTop - (S.y[i] * ct - S.z[i] * st) * sc;
        const xa = Math.max(0, Math.floor(cx - rpx)), xb = Math.min(W - 1, Math.ceil(cx + rpx));
        const ya = Math.max(0, Math.floor(cy - rpx)), yb = Math.min(Hpx - 1, Math.ceil(cy + rpx));
        for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) { const dx = xx + 0.5 - cx, dy = yy + 0.5 - cy; if (dx * dx + dy * dy <= r2) buf[yy * W + xx] = i; }
      }
      for (let yy = 0; yy < Hpx; yy++) for (let xx = 0; xx < W; xx++) { const b = buf[yy * W + xx]; if (b >= 0 && coloreadas(S.keys[b])) filas[yy]++; }
    }
  }
  const hist = [];
  for (let yy = 0; yy < Hpx; yy++) if (filas[yy]) { const v = yTop - (yy + 0.5); hist.push({ h: (v - vFF) / Himg, w: filas[yy] }); }
  const r = resumenPerfil(hist) || { media: 0, p50: 0, p90: 0, p95: 0, p98: 0, bandas: new Array(BANDAS.n).fill(0) };
  const ord = tiempos.slice().sort((a, b) => a - b);
  return Object.assign(r, { cuadros, primera: ord.length ? Math.min(...tiempos) : null, tiempos });
}

// Perfil medido en el video del sorteo 218 de ColorLoto (14-sep-2026), 82 cuadros limpios a 5 por segundo,
// píxeles visibles de las balotas de color, alturas desde el borde delantero del piso.
export const PERFIL_VIDEO_COLORLOTO = {
  fuente: 'Video oficial del sorteo 218 de ColorLoto (14-sep-2026), youtube.com/watch?v=6REO0YSo_0g, 5:19–5:45, medición cuadro a cuadro',
  media: 0.155, p50: 0.134, p90: 0.297, p95: 0.365, p98: 0.435,
  bandas: [0, 0.0022, 0.1613, 0.2133, 0.177, 0.1386, 0.1272, 0.0812, 0.0394, 0.0272, 0.0162, 0.0083, 0.0069, 0.0011, 0.0001, 0.0002, 0, 0, 0, 0, 0, 0],
  primera: 1.7, entre: 4.3,
  geometria: { diametroEnBalotas: 8.75, alturaEnBalotas: 16, bocaTubo: 0.30, elevacionCamara: 12 },
};

// Calibración de referencia hecha el 13-dic-2026 contra ese video (búsqueda de 66 configuraciones y corrección
// de tiempos). Validada con 8 semillas nuevas: distancia 0,40 ± 0,03 (sin suspensión densa, el mejor ajuste
// quedó en 0,54; con los parámetros anteriores, 1,40). tubeR es el valor del modelo usado en esa calibración.
export const CALIBRACION_REFERENCIA_COLORLOTO = {
  fecha: '2026-12-13',
  cambios: { voidage: 1, tubeR: 0.05, jetU: 7.005, jetD: 0.309, U: 0.823, ti: 0.438, swirl: 6.455, tMix: 1.7, tGap: 4.15 },
  geometria: { Rc: 0.175, Hc: 0.64, tubeDepth: 0.7 },
  validacion: { d: 0.401, semillas: 8, perfil: { media: 0.149, p50: 0.125, p90: 0.274, p98: 0.473, primera: 1.73,
    bandas: [0,  0,  0.1023,  0.2583,  0.2718,  0.163,  0.0822,  0.044,  0.0289,  0.0162,  0.0102,  0.0064,  0.0046,  0.0038,  0.0022,  0.0021,  0.0012,  0.0012,  0.0008,  0.0004,  0.0003,  0.0002] }, entre: 4.29 },
  comparacion: { antes: 1.40, sinSuspension: 0.54 },
};

// Parámetros que se ajustan al perfil medido (rangos realistas)
export const VARS_PERFIL = [['jetU', 6, 16], ['jetD', 0.10, 0.36], ['U', 0, 6], ['ti', 0.1, 0.8], ['swirl', 0, 8], ['tMix', 0.3, 3], ['tGap', 2.5, 5]];

// Geometría medida en el video, en unidades de la balota del modelo
export function geometriaMedida(params, objetivo) {
  const g = objetivo && objetivo.geometria; if (!g) return null;
  const Rb = (params && params.Rb) || 0.02;
  return { Rc: +(g.diametroEnBalotas * Rb).toFixed(4), Hc: +(g.alturaEnBalotas * 2 * Rb).toFixed(4), tubeDepth: +(1 - g.bocaTubo).toFixed(3) };
}

// Búsqueda al azar + refinamiento, con penalización por los tiempos de extracción observados
export function ajustarPerfil(params, stage, objetivo, { coloreadas = () => true, evaluaciones = 60, semillas = [1, 2], semilla = 12345, onProg = null } = {}) {
  const geo = geometriaMedida(params, objetivo);
  const base = Object.assign({}, params, { voidage: 1 }, geo ? { geom: Object.assign({}, params.geom || {}, { [stage.id]: Object.assign({}, (params.geom || {})[stage.id] || {}, geo) }) } : {});
  let s = semilla >>> 0; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const entreDe = (t, k) => { const L = []; for (let i = 0; i + k - 1 < t.length; i += k) { const a = t.slice(i, i + k); for (let j = 1; j < k; j++) L.push(a[j] - a[j - 1]); } return L.length ? L.reduce((x, y) => x + y, 0) / L.length : null; };
  const evalua = (cfg, sem) => {
    const R = perfilSimulado(Object.assign({}, base, cfg), stage, { semillas: sem, coloreadas, elevacion: (objetivo.geometria && objetivo.geometria.elevacionCamara) || 12 });
    const entre = entreDe(R.tiempos, stage.draw), d = distanciaPerfil(R, objetivo);
    const pen = (objetivo.primera == null ? 0 : R.primera == null ? 2 : 0.15 * Math.abs(R.primera - objetivo.primera)) + (objetivo.entre == null ? 0 : entre == null ? 2 : 0.1 * Math.abs(entre - objetivo.entre));
    return { cfg, R, entre, d, obj: d + pen };
  };
  const nExp = Math.max(8, Math.round(evaluaciones * 0.55)), L = []; let hechas = 0;
  for (let i = 0; i < nExp; i++) { const cfg = {}; for (const [k, a, b] of VARS_PERFIL) cfg[k] = +(a + r() * (b - a)).toFixed(3); L.push(evalua(cfg, semillas)); hechas++; if (onProg) onProg(hechas, evaluaciones + 1, L.reduce((m, e) => (e.obj < m.obj ? e : m))); }
  L.sort((a, b) => a.obj - b.obj);
  for (let it = 0; hechas < evaluaciones; it++) {
    const par = L[Math.floor(r() * Math.min(3, L.length))], sc = 0.25 * Math.pow(0.93, it), cfg = {};
    for (const [k, a, b] of VARS_PERFIL) cfg[k] = +Math.min(b, Math.max(a, par.cfg[k] + (r() * 2 - 1) * (b - a) * sc)).toFixed(3);
    L.push(evalua(cfg, semillas)); hechas++; L.sort((a, b) => a.obj - b.obj); if (onProg) onProg(hechas, evaluaciones + 1, L[0]);
  }
  // Los tiempos dependen sobre todo de la mezcla previa y de la pausa entre balotas, casi no de la nube:
  // se corrigen directamente con lo que falta o sobra frente al video y se conserva si mejora.
  let best = L[0];
  if (objetivo.primera != null && objetivo.entre != null && best.R.primera != null && best.entre != null) {
    const cfg = Object.assign({}, best.cfg, {
      tMix: +Math.min(3, Math.max(0.3, best.cfg.tMix + objetivo.primera - best.R.primera)).toFixed(3),
      tGap: +Math.min(5, Math.max(2.5, best.cfg.tGap + objetivo.entre - best.entre)).toFixed(3) });
    const e = evalua(cfg, semillas); hechas++; if (e.obj < best.obj) best = e; if (onProg) onProg(hechas, evaluaciones + 1, best);
  }
  const val = evalua(best.cfg, semillas.map(x => x + 100));
  const cambios = Object.assign({ voidage: 1 }, best.cfg);
  return { cambios, geometria: geo, ajuste: { d: best.d, perfil: best.R, entre: best.entre }, validacion: { d: val.d, perfil: val.R, entre: val.entre }, evaluaciones: hechas };
}
