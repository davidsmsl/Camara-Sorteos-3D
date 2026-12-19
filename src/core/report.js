// Informe de tendencias: la misma batería de pruebas del análisis estadístico, para todos los juegos.
// Se regenera con cada sorteo nuevo (en la app) y se escribe como hoja del Excel exportado.
import * as ST from './stats.js';
import { buildModels } from './predict.js';
import { eProcesoBayes } from './secuencial.js';
import { GAMES, COLORLOTO_COLORS } from './games.js';

const f = (v, n = 3) => (v === null || v === undefined || isNaN(v) ? '—' : Number(v).toFixed(n).replace('.', ','));
const fe = (v) => (v >= 0.01 ? f(v, v >= 10 ? 1 : 3) : Number(v).toExponential(1).replace('.', ',').replace('e', '×10^'));

function gameTests(gid, draws, opts = {}) {
  const g = GAMES[gid], st = g.stages[0], n = st.balls.length, k = st.draw;
  const rows = draws.filter(d => d.stages && d.stages[0]);
  const D = rows.map(r => r.stages[0]), N = D.length;
  const tests = [];
  const add = (prueba, observado, esperado, p, nota = '', yaCorregida = false) => tests.push({ prueba, observado, esperado, p, nota, yaCorregida });
  if (N < 10) return { juego: g.name, sorteos: N, tests, nota: 'Muy pocos sorteos para analizar.' };
  const consecutive = rows.every((r, i) => i === 0 || !r.sorteo || !rows[i - 1].sorteo || r.sorteo - rows[i - 1].sorteo === 1);
  const A = ST.analyzeStage(D, n, k);
  add('Todas las balotas salen igual (χ²)', `χ² ${f(A.chi, 1)}`, `gl ${A.df}`, A.p);
  const zs = A.balls.map(b => b.z), zmax = Math.max(...zs.map(Math.abs)), imax = zs.findIndex(z => Math.abs(z) === zmax);
  add(`Balota más desviada: ${st.balls[imax].name}`, `${A.freq[imax]} ${A.freq[imax] === 1 ? 'vez' : 'veces'}`, f(A.expected, 1), Math.min(1, ST.normP(zmax) * n), `p ya corregida por las ${n} balotas`, true);
  const sums = D.map(d => d.reduce((a, b) => a + b + 1, 0)), ms = sums.reduce((a, b) => a + b, 0) / N;
  if (gid !== 'colorloto') {
    const mu = k * (n + 1) / 2, vr = k * (n * n - 1) / 12 * (n - k) / (n - 1), z = (ms - mu) / Math.sqrt(vr / N);
    add('Suma media del sorteo', f(ms, 2), f(mu, 1), ST.normP(z));
    const odd = D.reduce((a, d) => a + d.filter(x => (x + 1) % 2 === 1).length, 0) / (N * k), oe = Math.ceil(n / 2) / n;
    add('Proporción de impares', f(odd * 100, 1) + ' %', f(oe * 100, 1) + ' %', ST.normP((odd - oe) / Math.sqrt(oe * (1 - oe) / (N * k))));
  }
  if (consecutive) add('Repetidos del sorteo anterior', f(A.overlap.mean), f(A.overlap.expected), A.overlap.p);
  const h = Math.floor(N / 2), hom = ST.homogeneity(ST.frequencies(D.slice(0, h), n), ST.frequencies(D.slice(h), n));
  add('Cambio entre primera y segunda mitad', `χ² ${f(hom.chi, 1)}`, `gl ${hom.df}`, hom.p);
  const days = {}; rows.forEach(r => { if (!r.fecha) return; const d = new Date(r.fecha + 'T12:00:00Z').getUTCDay(); (days[d] = days[d] || []).push(r.stages[0]); });
  const dk = Object.keys(days).filter(d => days[d].length >= 20);
  if (dk.length > 1) {
    const tab = dk.map(d => ST.frequencies(days[d], n)), rs = tab.map(r => r.reduce((a, b) => a + b, 0)), cs = tab[0].map((_, j) => tab.reduce((a, r) => a + r[j], 0)), T = rs.reduce((a, b) => a + b, 0);
    let chi = 0; tab.forEach((r, i) => r.forEach((o, j) => { const e = rs[i] * cs[j] / T; if (e) chi += (o - e) ** 2 / e; }));
    add('Efecto del día de la semana', `χ² ${f(chi, 1)}`, `gl ${(dk.length - 1) * (n - 1)}`, ST.chi2p(chi, (dk.length - 1) * (n - 1)));
  }
  const env = rows.filter(r => r.env).map(r => ({ stage: r.stages[0], env: r.env }));
  if (env.length >= 30) {
    const E = ST.envTests(env, n, k, gid === 'colorloto');
    if (E.temperatura) add('Efecto de la temperatura', `χ² ${f(E.temperatura.balotas.chi, 1)}`, `gl ${E.temperatura.balotas.gl}`, E.temperatura.balotas.p);
    if (E.presion) add('Efecto de la presión', `χ² ${f(E.presion.balotas.chi, 1)}`, `gl ${E.presion.balotas.gl}`, E.presion.balotas.p);
  }
  if (gid === 'colorloto') {
    const W = ST.colorlotoWeights(D);
    add('Colores uniformes', W.colors.map((c, i) => `${COLORLOTO_COLORS[i].name.slice(0, 2)} ${f(c.ratio, 2)}`).join(' · '), '1,00', W.colorTest.p);
    add('Números uniformes', W.numbers.map((c, i) => `${i + 1}:${f(c.ratio, 2)}`).join(' · '), '1,00', W.numberTest.p);
    add('Color independiente del número', `χ² ${f(W.independence.chi, 1)}`, 'gl 30', W.independence.p);
  }
  if (g.stages[1]) {
    const S = rows.filter(r => r.stages[1]).map(r => r.stages[1]), As = ST.analyzeStage(S, g.stages[1].balls.length, 1);
    add('Superbalota uniforme', `χ² ${f(As.chi, 1)}`, `gl ${As.df}`, As.p);
  }
  if (consecutive && N >= 60) for (const s of ['calientes', 'frias', 'rezagadas', 'repetir']) {
    const b = ST.backtest(D, n, k, s, 50);
    add(`Estrategia «${s}» (aciertos medios)`, f(b.mean), f(b.expected), b.p, `${b.tests} sorteos predichos sin mirar el futuro`);
  }
  if (!opts.fast && N > 40) {
    const M = buildModels({ draws: D, n, k, evaluate: true });
    if (M.previo.score) { const sc = M.previo.score; add('Modelo bayesiano (bits por sorteo frente al azar)', f(sc.bits, 4), '0', sc.bits > 0 && sc.se ? ST.normP(sc.bits / sc.se) / 2 : 1, sc.bits > 0 ? 'prueba de una cola: solo cuenta una ventaja' : 'por debajo de 0: el modelo aprende ruido, no hay ventaja'); }
  }
  if (!opts.fast && N > 60) {
    const E = eProcesoBayes(D, n, k, { cada: 10 });
    add('Monitoreo secuencial: e-valor del modelo bayesiano', `final ${fe(E.e)} · máximo ${fe(E.eMax)}`, 'evidencia si ≥ 20', E.pSiempre, `válido aunque se mire después de cada sorteo (desigualdad de Ville); p = 1/máximo`);
  }
  const m = tests.length;
  for (const t of tests) { t.pBonf = t.yaCorregida ? t.p : Math.min(1, t.p * m); t.alerta = t.pBonf < 0.05; }
  return { juego: g.name, sorteos: N, desde: rows[0].fecha, hasta: rows[N - 1].fecha, sorteoMin: rows[0].sorteo, sorteoMax: rows[N - 1].sorteo, completo: consecutive, tests };
}

export function trendReport(history, opts = {}) {
  const d0 = opts.now || new Date(), fecha = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
  const juegos = Object.keys(GAMES).map(gid => Object.assign({ id: gid }, gameTests(gid, history[gid] || [], opts)));
  const alertas = juegos.flatMap(j => j.tests.filter(t => t.alerta).map(t => `${j.juego}: ${t.prueba} (p corregida ${f(t.pBonf)})`));
  const total = juegos.reduce((a, j) => a + j.sorteos, 0);
  let md = `# Informe de tendencias de sorteos\n\nActualizado el ${fecha} con ${total.toLocaleString('es-CO')} sorteos.\n\n`;
  md += alertas.length ? `**Alertas (sobreviven a la corrección por pruebas múltiples):**\n\n${alertas.map(a => '- ' + a).join('\n')}\n\nUna alerta solo cuenta si se repite en los sorteos siguientes y tiene una explicación física.\n\n` : 'Ninguna prueba se aparta del azar después de corregir por el número de pruebas. No hay tendencia aprovechable.\n\n';
  for (const j of juegos) {
    md += `## ${j.juego}\n\n${j.sorteos} sorteos${j.sorteos ? ` (${j.sorteoMin}–${j.sorteoMax}, ${j.desde || '?'} a ${j.hasta || '?'})` : ''}${j.completo === false ? ' · el histórico tiene huecos: no se miden repeticiones ni estrategias' : ''}.\n\n`;
    if (!j.tests.length) { md += `${j.nota || 'Sin datos.'}\n\n`; continue; }
    md += `| Prueba | Observado | Esperado | p | p corregida |\n| --- | --- | --- | --- | --- |\n`;
    md += j.tests.map(t => `| ${t.prueba} | ${t.observado} | ${t.esperado} | ${f(t.p)} | ${t.alerta ? '**' + f(t.pBonf) + '**' : f(t.pBonf)} |`).join('\n') + '\n\n';
  }
  return { fecha, total, juegos, alertas, md };
}
