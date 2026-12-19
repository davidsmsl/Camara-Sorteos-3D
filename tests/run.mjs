// Pruebas del núcleo (sin interfaz): node tests/run.mjs
import assert from 'node:assert/strict';
import { GAMES, parseDrawLine, extractDate, jackpotOdds } from '../src/core/games.js';
import { runDraw, createSim, DEFAULT_PARAMS, environment, stageParams, mouthY } from '../src/core/physics3d.js';
import * as ST from '../src/core/stats.js';
import { buildModels, inclusionProbs, comboProb } from '../src/core/predict.js';
import { importWorkbook, airDensity } from '../src/core/importers.js';
import { behaviorMetrics } from '../src/core/physics3d.js';
import fs from 'node:fs';
import { trendReport } from '../src/core/report.js';
import { skyAt, bogotaDate } from '../src/core/astro.js';
import { exploreBatch, verifyConfig, applyConfig, EXPLORE_VARS, chanceByHits } from '../src/core/explore.js';
import { createRequire } from 'node:module';
import { numeroSorteo, parseList } from '../src/scraper.js';
import { conciliar, recalificarSituaciones, recalificarCasos, firma, sorteoValido } from '../src/core/datos.js';
import { factorModelo, factorAciertos, eProcesoBayes, ajusteAlAzar, prediccion, calificar } from '../src/core/secuencial.js';
import { leerClima, ambienteSorteo, plan as planClima } from '../src/core/clima.js';
import { memoriaDeMezcla } from '../src/core/mezcla.js';
import { perfilSimulado, distanciaPerfil, resumenPerfil, PERFIL_VIDEO_COLORLOTO, geometriaMedida, CALIBRACION_REFERENCIA_COLORLOTO } from '../src/core/perfil.js';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
let ok = 0; const t = (name, fn) => { fn(); ok++; console.log('✓', name); };

t('probabilidades del premio mayor', () => {
  assert.equal(jackpotOdds(GAMES.colorloto), 5245786);
  assert.equal(jackpotOdds(GAMES.baloto), 962598 * 16);
  assert.equal(jackpotOdds(GAMES.miloto), 575757);
});
t('lectura de líneas', () => {
  assert.deepEqual(parseDrawLine(GAMES.colorloto, '6 (rojo) - 6 (verde) - 5 (amarillo) - 5 (azul) - 5 (blanco) - 2 (blanco)').stages[0], [19, 26, 4, 11, 32, 29]);
  assert.deepEqual(parseDrawLine(GAMES.baloto, '2026-09-05, 2724, 17 12 31 28 11, 15').stages, [[16, 11, 30, 27, 10], [14]]);
  assert.equal(parseDrawLine(GAMES.miloto, '1 2 3 4 40'), null);
  assert.equal(extractDate('05/09/2026 x'), '2026-09-05');
});
t('ambiente de Bogotá', () => {
  const E = environment(DEFAULT_PARAMS);
  assert.ok(E.rho > 0.85 && E.rho < 0.97, 'densidad ' + E.rho);
  assert.ok(Math.abs(E.g - 9.7735) < 0.003, 'g ' + E.g);
});
t('sorteo completo determinista y sin repetidas', () => {
  const a = runDraw(GAMES.baloto, [{}], 42), b = runDraw(GAMES.baloto, [{}], 42);
  assert.deepEqual(a.map(s => s.map(d => d.key)), b.map(s => s.map(d => d.key)));
  assert.equal(a[0].length, 5); assert.equal(a[1].length, 1);
  assert.equal(new Set(a[0].map(d => d.key)).size, 5);
});
for (const [nombre, st] of [['cilindro (ColorLoto)', GAMES.colorloto.stages[0]], ['esfera (Superbalota)', GAMES.baloto.stages[1]]]) t(`la cámara ${nombre} contiene las balotas, el tubo no se atraviesa y no hay superposición`, () => {
  const p = stageParams({}, st), s = createSim(p, st, 3), cyl = p.chamber === 'cilindro', ym = mouthY(p);
  let fuera = 0, pared = 0, minD = 1;
  while (s.t < 16 && !s.done) {
    s.step(p.dt); if (s.steps % 20) continue;
    for (let i = 0; i < s.N; i++) if (s.alive[i] === 1) {
      const rc = Math.hypot(s.x[i], s.z[i]);
      if (cyl ? rc > p.Rc - p.Rb + 2e-3 || Math.abs(s.y[i]) > p.Hc / 2 - p.Rb + 2e-3 : Math.hypot(rc, s.y[i]) > p.Rc - p.Rb + 2e-3) fuera++;
      if (s.y[i] > ym + p.Rb && Math.abs(rc - p.tubeR) < p.Rb * 0.9) pared++;
      for (let j = i + 1; j < s.N; j++) if (s.alive[j] === 1) minD = Math.min(minD, Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j], s.z[i] - s.z[j]));
    }
  }
  assert.equal(fuera, 0); assert.equal(pared, 0);
  assert.ok(minD > 2 * p.Rb * 0.8, 'distancia ' + minD);
});
t('geometrías por defecto: cilindros y esfera de la Superbalota', () => {
  assert.equal(stageParams({}, GAMES.baloto.stages[0]).chamber, 'cilindro');
  assert.equal(stageParams({}, GAMES.baloto.stages[1]).chamber, 'esfera');
  assert.equal(stageParams({}, GAMES.colorloto.stages[0]).chamber, 'cilindro');
  assert.equal(stageParams({}, GAMES.miloto.stages[0]).chamber, 'cilindro');
  const d1 = stageParams({}, GAMES.baloto.stages[0]).tubeDepth, d2 = stageParams({}, GAMES.baloto.stages[1]).tubeDepth;
  assert.ok(d1 >= 0.6 && d1 <= 0.75 && d2 >= 0.5 && d2 <= 0.65);
  assert.equal(stageParams({ geom: { super: { tubeDepth: 0.52 } } }, GAMES.baloto.stages[1]).tubeDepth, 0.52);
});
// histórico sintético uniforme
let s = 99; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const synth = (n, k, D, bias) => Array.from({ length: D }, () => { const w = Array.from({ length: n }, (_, i) => (bias && i < 7 ? 1.6 : 1)); const out = []; const av = [...Array(n).keys()]; for (let j = 0; j < k; j++) { const tot = av.reduce((a, i) => a + w[i], 0); let x = r() * tot, q = 0; for (; q < av.length - 1; q++) { x -= w[av[q]]; if (x <= 0) break; } out.push(av.splice(q, 1)[0]); } return out; });
const uni = synth(42, 6, 400, false), sesg = synth(42, 6, 400, true);
t('uniformidad: azar pasa, sesgo se detecta', () => {
  assert.ok(ST.analyzeStage(uni, 42, 6).p > 0.01);
  assert.ok(ST.analyzeStage(sesg, 42, 6).p < 0.001);
  const W = ST.colorlotoWeights(sesg); assert.ok(W.colors[0].z > 3, 'amarillo z ' + W.colors[0].z);
});
t('backtesting: sin ventaja en azar', () => {
  for (const id of Object.keys(ST.STRATEGIES)) { const b = ST.backtest(uni, 42, 6, id, 50); assert.ok(Math.abs(b.z) < 3.5, id + ' z ' + b.z); }
});
t('inclusión suma k y combo uniforme = 1/C', () => {
  const pi = inclusionProbs(new Array(42).fill(1), 6, 5000); assert.ok(Math.abs(pi.reduce((a, b) => a + b, 0) - 6) < 1e-9);
  assert.ok(Math.abs(comboProb(new Array(42).fill(1), [0, 1, 2, 3, 4, 5]) * 5245786 - 1) < 1e-6);
});
t('modelos: sin ventaja en azar, ventaja con sesgo', () => {
  const simF = new Array(42).fill(100);
  const Mu = buildModels({ draws: uni.slice(0, 150), n: 42, k: 6, simFreq: simF, taus: [20, 200] });
  assert.ok(Math.abs(Mu.previo.score.bits / Mu.previo.score.se) < 3);
  // aun con 7 balotas 60 % más propensas, la ventaja medible es de décimas de bit por sorteo
  const Mb = buildModels({ draws: sesg, n: 42, k: 6, simFreq: simF, taus: [20, 200] });
  assert.ok(Mb.previo.score.bits > 0, 'bits ' + Mb.previo.score.bits);
  assert.ok(Mb.previo.top.filter(i => i < 7).length >= 4);
});
t('importador de Excel: formatos del usuario', () => {
  const sheets = {
    ColorLoto_Dataset_IA: [['sorteo_id', 'fecha_iso', 'n1', 'color_1', 'n2', 'color_2', 'n3', 'color_3', 'n4', 'color_4', 'n5', 'color_5', 'n6', 'color_6', 'temp_nocturna_c', 'presion_kpa'], [228, '2026-10-19', 2, 'Azul', 4, 'Amarillo', 5, 'Azul', 5, 'Verde', 6, 'Blanco', 7, 'Amarillo', 11.8, 75.03], [227, '2026-10-15', 2, 'Blanco', 2, 'Amarillo', 3, 'Negro', 3, 'Amarillo', 4, 'Azul', 7, 'Amarillo', 10.8, 74.93], [226, '2026-10-12', 2, 'Azul', 2, 'Azul', 3, 'Negro', 3, 'Amarillo', 4, 'Azul', 7, 'Amarillo', 10.8, 74.93]],
    Baloto_Tradicional: [['TÍTULO'], [], ['N° Sorteo', 'Año', 'Fecha', 'Día', 'B1', 'B2', 'B3', 'B4', 'B5', 'Super Balota', 'Combinación', 'Suma', 'Temp. Nocturna (°C)', 'Densidad del aire (kg/m³)', 'Presión (kPa)', 'Gravedad local (m/s²)'], [2724, 2026, 46314, 'Lunes', 6, 19, 20, 25, 28, 4, '', null, 11.8, null, 75.03, 9.7741]],
  };
  const r = importWorkbook(sheets, 'prueba');
  assert.deepEqual(r.draws.colorloto[1].stages[0], [8, 3, 11, 25, 33, 6]);
  assert.equal(r.draws.colorloto.length, 2);            // la 226 de prueba repite «2 Azul» y se rechaza
  assert.deepEqual(r.report[0].invalidas, ['colorloto 226']);
  const b = r.draws.baloto[0]; assert.equal(b.fecha, '2026-10-19'); assert.deepEqual(b.stages, [[5, 18, 19, 24, 27], [3]]); assert.equal(b.env.presKPa, 75.03);
  assert.ok(Math.abs(airDensity(75.03, 11.8) - 0.9172) < 0.001);
});
t('datos incluidos: completos y válidos', () => {
  const seed = JSON.parse(fs.readFileSync(new URL('../src/data/semilla.json', import.meta.url)));
  assert.equal(seed.draws.baloto.length, 469); assert.equal(seed.draws.revancha.length, 469);
  const last = seed.draws.baloto[seed.draws.baloto.length - 1]; assert.equal(last.sorteo, 2724); assert.deepEqual(last.stages, [[5, 18, 19, 24, 27], [3]]);
  for (const d of seed.draws.colorloto) assert.equal(new Set(d.stages[0]).size, 6);
});
t('ambiente: sin efecto en datos aleatorios', () => {
  const e = uni.map((d, i) => ({ stage: d, env: { tempC: 10 + (i % 7) / 3, presKPa: 75 + (i % 5) / 20 } }));
  const T = ST.envTests(e, 42, 6, true); assert.ok(T.temperatura.balotas.p > 0.001 && T.presion.correlacion_suma.p > 0.001);
});
t('métricas de comportamiento en rango', () => {
  const m = behaviorMetrics({}, GAMES.miloto.stages[0], [3], 2);
  for (const k of ['alturaMax', 'alturaMedia', 'enAire']) assert.ok(m[k] >= 0 && m[k] <= 1, k + ' ' + m[k]);
  assert.ok(m.alturaMax >= m.alturaMedia); assert.ok(m.entre > 0);
});
t('informe de tendencias: sin alertas en datos al azar, alerta con sesgo', () => {
  const mk = (D) => D.map((d, i) => ({ sorteo: i + 1, fecha: `2026-01-${String(i % 28 + 1).padStart(2, '0')}`, stages: [d] }));
  assert.equal(trendReport({ colorloto: mk(uni) }, { fast: true }).alertas.length, 0);
  assert.ok(trendReport({ colorloto: mk(sesg) }, { fast: true }).alertas.length > 0);
});
const XLSX = require('xlsx'), { exportAll } = require('../excel-writer.cjs');
const seedX = JSON.parse(fs.readFileSync(new URL('../src/data/semilla.json', import.meta.url)));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xls-'));
const files = await exportAll(seedX.draws, trendReport(seedX.draws, { fast: true }), dir);
t('Excel exportado vuelve a importarse sin diferencias', () => {
  const back = {};
  for (const f of files) { const wb = XLSX.readFile(f); const r = importWorkbook(Object.fromEntries(wb.SheetNames.map(n => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })])), 'x'); for (const g in r.draws) (back[g] = back[g] || []).push(...r.draws[g]); }
  for (const g of ['colorloto', 'miloto', 'baloto', 'revancha']) {
    const m = new Map(back[g].map(d => [d.sorteo, d]));
    assert.equal(m.size, seedX.draws[g].length, g);
    for (const d of seedX.draws[g]) { const b = m.get(d.sorteo); assert.equal(b.fecha, d.fecha); assert.deepEqual(b.stages.map(x => [...x].sort((p, q) => p - q)), d.stages.map(x => [...x].sort((p, q) => p - q))); }
  }
});
t('astronomía: fases y eclipse', () => {
  assert.ok(Math.abs(skyAt(new Date('2024-04-23T23:49:00Z')).elongacion - 180) < 2);   // luna llena
  assert.ok(skyAt(new Date('2024-04-08T18:21:00Z')).elongacion < 2 || skyAt(new Date('2024-04-08T18:21:00Z')).elongacion > 358); // luna nueva
  const e = skyAt(new Date('2024-04-08T18:42:00Z'), 32.78, -96.8);                   // eclipse total en Dallas
  assert.ok(Math.abs(e.sunElev - e.moonElev) < 1.5 && Math.abs(e.sunAz - e.moonAz) < 1.5);
  assert.equal(bogotaDate('2026-10-19', '22:00').toISOString(), '2026-10-20T03:00:00.000Z');
});
t('bucle: fija el ambiente del día y varía la máquina', () => {
  const ctx = { tempC: 11.8, presKPa: 75.03, moonElev: 41, moonAz: 240, moonDistKm: 398868, sunElev: -64, sunAz: 255 };
  const p = applyConfig({}, { jetU: 15, Rc: 0.22, Hc: 0.7 }, ctx, 'colorloto');
  assert.equal(p.jetU, 15); assert.equal(p.tempC, 11.8); assert.equal(p.moonElev, 41); assert.equal(p.geom.main.Rc, 0.22);
  const tg = [{ id: 's1', sorteo: 1, fecha: '2026-10-19', stages: [[0, 1, 2, 3, 4, 5]], ctx }];
  const r = exploreBatch({ game: 'colorloto', base: {}, targets: tg, vars: EXPLORE_VARS, iters: 2, seed0: 5, saveMin: 0 });
  assert.equal(r.sims, 2); assert.equal(r.rows.length, 2); assert.ok(r.rows[0].cfg.jetU >= 8 && r.rows[0].cfg.jetU <= 20);
  assert.ok(Math.abs(chanceByHits('colorloto').reduce((a, b) => a + b, 0) - 1) < 1e-12);
  const v = verifyConfig({ game: 'colorloto', base: {}, cfg: r.rows[0].cfg, target: tg[0], R: 2 });
  assert.equal(v.R, 2); assert.ok(v.p >= 0 && v.p <= 1);
});
/* ---------------- v1.6 ---------------- */
t('descargador: número de sorteo con punto de miles y sin confundirlo con las balotas', () => {
  assert.equal(numeroSorteo('SORTEO 2.728 Miércoles 28 de Octubre de 2026 ACUMULADO DEL SORTEO: $17.600 MILLONES MIRA EL VIDEO OFICIAL DEL SORTEO 11 23 29 36 43 16'), 2728);
  assert.equal(numeroSorteo('SORTEO #243 10 de Diciembre de 2026 ACUMULADO DEL SORTEO: $2.380 MILLONES 6 6 3 4 6 7'), 243);
  assert.equal(numeroSorteo('RESULTADOS SORTEO #657 Viernes 11 de Diciembre de 2026 04 06 10 34 36'), 657);
  assert.equal(numeroSorteo('MIRA EL VIDEO OFICIAL DEL SORTEO 11 23 29 36 43 16'), null);
});
t('descargador: filas de los listados oficiales (con colores de ColorLoto)', () => {
  const f = (n) => fs.readFileSync(new URL(`./fixtures/${n}.html`, import.meta.url), 'utf8');
  assert.deepEqual(parseList(f('listado-baloto'), 'baloto'), [{ sorteo: 2747, fecha: '2026-12-12', stages: [[11, 12, 21, 28, 41], [9]] }]);
  assert.deepEqual(parseList(f('listado-baloto'), 'revancha'), [{ sorteo: 2747, fecha: '2026-12-12', stages: [[10, 13, 16, 22, 32], [3]] }]);
  assert.deepEqual(parseList(f('listado-colorloto'), 'colorloto').map(d => [d.sorteo, d.fecha, d.stages[0]]), [[243, '2026-12-10', [5, 12, 16, 31, 33, 41]], [242, '2026-12-07', [9, 21, 30, 32, 33, 34]]]);
  assert.deepEqual(parseList(f('listado-miloto'), 'miloto').map(d => [d.sorteo, d.stages[0]]), [[657, [3, 5, 9, 33, 35]], [656, [5, 11, 16, 19, 20]]]);
});
t('histórico oficial incluido: completo, sin huecos y con las sumas de control de la descarga', () => {
  const O = JSON.parse(fs.readFileSync(new URL('../src/data/oficial.json', import.meta.url), 'utf8'));
  const esperado = { baloto: [667, 75227], revancha: [667, 75852], miloto: [657, 61768], colorloto: [243, 30438] };
  for (const [g, [n, suma]] of Object.entries(esperado)) {
    const L = O.draws[g]; assert.equal(L.length, n, g);
    L.forEach((d, i) => { if (i) assert.equal(d.sorteo, L[i - 1].sorteo + 1, `${g} hueco en ${d.sorteo}`); assert.ok(sorteoValido(g, d), `${g} ${d.sorteo}`); });
    assert.equal(L.reduce((a, d) => a + d.stages.flat().reduce((x, y) => x + y, 0), 0), suma, g);
  }
  // ColorLoto 228 con sus colores verificados: 4 y 7 amarillo, 2 y 5 azul, 5 verde, 6 blanco
  assert.deepEqual(O.draws.colorloto.find(d => d.sorteo === 228).stages[0].slice().sort((a, b) => a - b), [3, 6, 8, 11, 25, 33]);
});
t('conciliación: corrige número, quita duplicados, reemplaza lo errado y conserva el ambiente', () => {
  const off = [{ sorteo: 10, fecha: '2026-01-01', stages: [[0, 1, 2, 3, 4], [0]] }, { sorteo: 11, fecha: '2026-01-03', stages: [[5, 6, 7, 8, 9], [1]] }, { sorteo: 12, fecha: '2026-01-05', stages: [[10, 11, 12, 13, 14], [2]] }];
  const mios = [
    { sorteo: 10, fecha: '2026-01-01', stages: [[4, 3, 2, 1, 0], [0]], env: { tempC: 11, presKPa: 75 } }, // correcto (otro orden)
    { sorteo: 6, fecha: '2026-01-03', stages: [[5, 6, 7, 8, 9], [1]], fuente: 'web' },                  // número mal leído
    { sorteo: 11, fecha: '2026-01-03', stages: [[5, 6, 7, 8, 9], [1]] },                                 // duplicado
    { sorteo: 12, fecha: '2026-01-05', stages: [[20, 21, 22, 23, 24], [2]] },                            // balotas que no son
    { sorteo: 13, fecha: '2026-01-07', stages: [[1, 2, 3, 4, 5], [3]] },                                 // posterior a lo verificado
  ];
  const { history, informe } = conciliar('baloto', mios, off);
  assert.deepEqual(history.map(d => d.sorteo), [10, 11, 12, 13]);
  assert.equal(informe.correctos, 1); assert.equal(informe.numeroCorregido.length, 1); assert.equal(informe.numeroCorregido[0].oficial, 11);
  assert.equal(informe.duplicados.length, 1); assert.equal(informe.noCoinciden.length, 1); assert.equal(informe.completados, 0); assert.equal(informe.posteriores, 1);
  assert.equal(history[0].env.tempC, 11); assert.equal(firma('baloto', history[2]), firma('baloto', off[2]));
  // ColorLoto con colores inventados: se reconoce como "números bien, colores mal"
  const c = conciliar('colorloto', [{ sorteo: 75, fecha: '2025-05-01', stages: [[29, 17, 26, 13, 1, 40]] }], [{ sorteo: 75, fecha: '2025-05-01', stages: [[8, 17, 19, 20, 36, 40]] }]);
  assert.equal(c.informe.noCoinciden[0].tipo, 'números bien, colores mal');
});
t('recalificación de situaciones y casos contra el sorteo oficial', () => {
  const H = [{ sorteo: 5, fecha: '2026-02-02', stages: [[0, 1, 2, 3, 4, 5]] }];
  const rows = [{ sorteo: 5, fecha: '2026-02-02', real: [[0, 1, 2, 3, 4, 9]], sim: [[0, 1, 2, 3, 9, 10]], h: 5 }, { sorteo: 5, fecha: '2026-02-02', real: [[0, 1, 2, 3, 4, 5]], sim: [[0, 1, 2, 3, 4, 10]], h: 5 }];
  const r = recalificarSituaciones('colorloto', rows, H);
  assert.equal(r.erradas, 1); assert.equal(rows[0].objetivoErrado, true); assert.equal(rows[0].hOficial, 4); assert.equal(rows[1].objetivoErrado, undefined);
  const cases = [{ stages: [[0, 1, 2, 3, 4, 10]], best: 6, matches: [{ fecha: '2026-02-02', sorteo: 5, hits: 6 }] }];
  assert.equal(recalificarCasos('colorloto', cases, H).cambian, 1); assert.equal(cases[0].best, 5);
});
t('e-valores: la apuesta es justa bajo azar (factor medio 1) y suma 1 sobre todas las combinaciones', () => {
  // suma exacta de P_modelo(S) sobre todas las combinaciones de 3 de 8
  const w = [1, 2, 3, 1, 1, 5, 2, 1]; let tot = 0;
  for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) for (let c = b + 1; c < 8; c++) tot += factorModelo(w, [a, b, c], 8, 3) / 56;
  assert.ok(Math.abs(tot - 1) < 1e-9, 'Σ factor·P_azar = 1');
  const p = ST.hypergeomDist(39, 5, 5); assert.ok(Math.abs(p.reduce((s, x, h) => s + x * factorAciertos(h, 39, 5), 0) - 1) < 1e-12);
  // bajo azar el e-proceso rara vez pasa de 20 (Ville): 60 historias simuladas
  let pasa = 0, seed = 3; const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let s = 0; s < 60; s++) {
    const D = Array.from({ length: 120 }, () => { const a = [...Array(20).keys()]; for (let i = 0; i < 4; i++) { const j = i + Math.floor(r() * (20 - i)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, 4); });
    if (eProcesoBayes(D, 20, 4, { inicio: 20 }).eMax >= 20) pasa++;
  }
  assert.ok(pasa <= 6, `cruces de 20 bajo azar: ${pasa}/60`);
});
t('calibración de los valores p: bajo azar, p < 0,05 sale ~5 % de las veces', () => {
  let seed = 11, bajos = 0; const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const ps = [];
  for (let s = 0; s < 400; s++) {
    const D = Array.from({ length: 150 }, () => { const a = [...Array(25).keys()]; for (let i = 0; i < 5; i++) { const j = i + Math.floor(r() * (25 - i)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, 5); });
    const p = ST.analyzeStage(D, 25, 5).p; ps.push(p); if (p < 0.05) bajos++;
  }
  assert.ok(bajos >= 8 && bajos <= 36, `p<0,05 en ${bajos}/400`);
  ps.sort((a, b) => a - b); const ks = Math.max(...ps.map((v, i) => Math.abs(v - (i + 0.5) / ps.length)));
  assert.ok(ks < 0.1, `distancia KS a la uniforme ${ks.toFixed(3)}`);
});
t('bucle: la prueba de ajuste reconoce el azar y detecta un exceso', () => {
  const p = ST.hypergeomDist(42, 6, 6), N = 100000;
  const azar = p.map(x => Math.round(N * x)); assert.ok(ajusteAlAzar(azar, 42, 6).p > 0.5);
  const sesgo = azar.slice(); sesgo[3] += 900; sesgo[0] -= 900; assert.ok(ajusteAlAzar(sesgo, 42, 6).p < 1e-6);
});
t('pre-registro: predice antes y califica cuando sale el sorteo', () => {
  const H = Array.from({ length: 60 }, (_, i) => ({ sorteo: i + 1, fecha: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, stages: [[i % 39, (i + 3) % 39, (i + 7) % 39, (i + 11) % 39, (i + 17) % 39].sort((a, b) => a - b)] }));
  const pr = prediccion('miloto', H.slice(0, 59), 39, 5, { siguiente: 60, basadoEn: 59 });
  assert.equal(pr.sorteo, 60); assert.equal(pr.modelos.bayes.top.length, 5);
  const c = calificar([pr], H, 39, 5); assert.equal(c.evaluados, 1); assert.ok(c.resumen.every(x => x.sorteos === 1 && x.e > 0));
});
t('clima real: lectura de Open-Meteo y hora del sorteo', () => {
  const j = { hourly_units: { surface_pressure: 'hPa' }, hourly: { time: ['2026-10-19T22:00', '2026-10-19T23:00'], temperature_2m: [12.1, 11.4], relative_humidity_2m: [80, 84], surface_pressure: [752.3, 752.9] } };
  const m = leerClima(j);
  assert.deepEqual(ambienteSorteo(m, '2026-10-19', '23:00'), { tempC: 11.4, RH: 84, presKPa: 75.29, fuente: 'Open-Meteo (ERA5), hora del sorteo' });
  assert.equal(ambienteSorteo(m, '2026-10-19', '22:00').tempC, 12.1);
  const u = planClima(['2023-01-04', '2024-06-01', '2026-12-12'], new Date('2026-12-13T12:00:00Z'));
  assert.equal(u.length, 3); assert.ok(u[0].includes('start_date=2023-01-04') && u[2].includes('past_days'));
});
t('memoria de la mezcla: mide el puesto de carga de las extraídas', () => {
  const r = memoriaDeMezcla(GAMES.miloto.stages[0], {}, { tiempos: [1], R: 2 });
  assert.equal(r.filas.length, 1); assert.equal(r.filas[0].sorteos, 2); assert.ok(r.filas[0].puestoMedio >= 0 && r.filas[0].puestoMedio <= 38);
});
t('suspensión densa: apagada no cambia nada; encendida empuja más al lecho apretado', () => {
  const st = GAMES.colorloto.stages[0];
  const a = runDraw(GAMES.colorloto, [{ jetU: 9, tMix: 1, tGap: 3 }], 77), b = runDraw(GAMES.colorloto, [{ jetU: 9, tMix: 1, tGap: 3, voidage: 0 }], 77);
  assert.deepEqual(a[0].map(x => [x.key, x.t]), b[0].map(x => [x.key, x.t]));
  const geo = { geom: { main: geometriaMedida({ Rb: 0.02 }, PERFIL_VIDEO_COLORLOTO) } };
  // porosidad del lecho en reposo: entre balotas apretadas ε < 1; sin el modelo, ε = 1
  for (const vo of [0, 1]) {
    const p = stageParams(Object.assign({ jetU: 9, voidage: vo }, geo), st), S = createSim(p, st, 3);
    while (S.t < S.tAir - 0.05) S.step(p.dt);
    const e = Array.from(S.eps).slice(0, S.N), m = e.reduce((x, y) => x + y, 0) / e.length;
    if (vo) assert.ok(m > 0.4 && m < 0.9, `ε medio del lecho ${m}`); else assert.equal(m, 1);
  }
  // con el mismo soplador, el lecho apretado recibe más empuje y la nube sube más
  const cfg = { jetU: 9, jetD: 0.2, U: 2, ti: 0.3, tMix: 1, tGap: 3 };
  const sin = perfilSimulado(Object.assign({}, cfg, geo), st, { semillas: [3], coloreadas: k => k < 28 });
  const con = perfilSimulado(Object.assign({ voidage: 1 }, cfg, geo), st, { semillas: [3], coloreadas: k => k < 28 });
  assert.ok(con.media > sin.media, `altura media con ${con.media} > sin ${sin.media}`);
  assert.ok(distanciaPerfil(PERFIL_VIDEO_COLORLOTO, PERFIL_VIDEO_COLORLOTO) === 0);
  const r = resumenPerfil([{ h: 0.1, w: 1 }, { h: 0.3, w: 1 }]); assert.ok(Math.abs(r.media - 0.2) < 1e-12 && r.bandas.reduce((x, y) => x + y, 0) > 0.999);
});
t('calibración de referencia: la nube simulada se parece a la del video', () => {
  const st = GAMES.colorloto.stages[0], C = CALIBRACION_REFERENCIA_COLORLOTO;
  const P = Object.assign({}, C.cambios, { geom: { main: C.geometria } });
  assert.deepEqual(C.geometria, geometriaMedida({ Rb: 0.02 }, PERFIL_VIDEO_COLORLOTO));
  const R = perfilSimulado(P, st, { semillas: [5], coloreadas: k => k < 28 });
  const d = distanciaPerfil(R, PERFIL_VIDEO_COLORLOTO);
  assert.ok(d < 0.6, `distancia ${d}`); assert.ok(R.p98 < 0.6 && R.media < 0.2, `p98 ${R.p98}, media ${R.media}`);
  assert.ok(Math.abs(C.validacion.perfil.bandas.reduce((x, y) => x + y, 0) - 1) < 0.002);
});
console.log(`\n${ok} pruebas superadas`);
