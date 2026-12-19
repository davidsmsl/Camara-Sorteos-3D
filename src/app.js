import { GAMES, GAME_IDS, COLORLOTO_COLORS, jackpotOdds, parseDrawLine, extractDate, comb } from './core/games.js';
import { DEFAULT_PARAMS, createSim, forceTable, stageParams } from './core/physics3d.js';
import * as ST from './core/stats.js';
import { importWorkbook } from './core/importers.js';
import { EXPLORE_VARS, applyConfig, chanceByHits } from './core/explore.js';
import { skyAt, bogotaDate, DRAW_TIME } from './core/astro.js';
import { Machine3D } from './render3d.js';
import { runAgent, askJSON } from './agent.js';
import { syncGame, DEFAULT_SOURCES } from './scraper.js';
import { conciliar, recalificarSituaciones, recalificarCasos, recalificarAvisos, resumenConciliacion, sorteoValido } from './core/datos.js';
import { prediccion, calificar, textoCanonico, ajusteAlAzar, UMBRAL_E } from './core/secuencial.js';
import { plan as planClima, leerClima, ambienteSorteo } from './core/clima.js';
import { PERFIL_VIDEO_COLORLOTO, BANDAS, geometriaMedida, distanciaPerfil, CALIBRACION_REFERENCIA_COLORLOTO } from './core/perfil.js';

const VERSION = '1.6.1';
const DATOS_VER = '2026-12-13';

const $ = (id) => document.getElementById(id);
const dec = (v, n = 2) => (v === null || v === undefined || isNaN(v) ? '—' : Number(v).toFixed(n).replace('.', ','));
const pct = (v, n = 1) => dec(v * 100, n) + ' %';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtP = (p) => (p < 0.001 ? '< 0,001' : dec(p, 3));
const verdict = (p) => (p < 0.01 ? '<span class="bad">desviación significativa</span>' : p < 0.05 ? '<span class="warn">indicio débil</span>' : '<span class="good">compatible con azar</span>');
function toast(msg, ms = 3500) { const t = $('toast'); t.innerHTML = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms); }

const DEFAULT_MIN_HITS = { colorloto: 5, baloto: 4, revancha: 4, miloto: 4 };
const S = { game: 'colorloto', settings: {}, params: {}, history: {}, cases: {}, mc: {}, calib: {}, proposals: [], agentRunning: false };

/* ---------------- datos ---------------- */
async function loadAll() {
  S.settings = Object.assign({ provider: 'local', anthropicModel: 'claude-sonnet-5-5', openaiBase: 'https://api.openai.com/v1', openaiModel: '', localBase: 'http://localhost:1234/v1', localModel: '', localNoTools: false, geminiModel: 'gemini-3.8-flash', deepseekModel: 'deepseek-flash', sources: {}, minHits: {}, autoAgent: { enabled: false, minutes: 360, preset: 'actualizar', apply: false, last: 0 }, mcN: 200, excelAuto: { enabled: false, folder: '' }, notifyFrom: {}, desktopNotify: true, bg: { games: ['colorloto', 'baloto', 'revancha', 'miloto'], batch: 40 } }, await window.api.settings.get());
  for (const g of GAME_IDS) {
    S.params[g] = Object.assign({}, DEFAULT_PARAMS, await window.api.store.get('params-' + g, {}));
    S.history[g] = (await window.api.store.get('history-' + g, { draws: [] })).draws || [];
    S.cases[g] = (await window.api.store.get('cases-' + g, { cases: [] })).cases || [];
    S.mc[g] = await window.api.store.get('mc-' + g, null);
    S.calib[g] = await window.api.store.get('calib-' + g, {});
  }
  S.proposals = await window.api.store.get('proposals', []);
  S.obs = await window.api.store.get('obs', {});
  S.trend = await window.api.store.get('trend', null);
  S.notifs = await window.api.store.get('notificaciones', []);
  S.search = await window.api.store.get('busqueda', {});
  S.ex = {}; S.sit = {};
  for (const g of GAME_IDS) { S.ex[g] = await window.api.store.get('explorador-' + g, null); S.sit[g] = await window.api.store.get('situaciones-' + g, []); }
  S.prereg = {}; for (const g of GAME_IDS) S.prereg[g] = await window.api.store.get('preregistro-' + g, []);
  S.migracion = await window.api.store.get('migracion-1.6', null);
  // v1.6: el histórico se reemplaza por el oficial verificado de baloto.com (con respaldo de lo anterior)
  if (S.settings.datos16 !== DATOS_VER) await migrar16();
  // respaldo si no se pudo cargar el histórico oficial: datos de los Excel del usuario (versiones anteriores)
  if (!S.settings.datos16 && S.settings.semilla !== '2026-10-20') {
    try {
      const seed = await (await fetch('data/semilla.json')).json();
      for (const g of GAME_IDS) if (seed.draws[g]) addDraws(g, seed.draws[g], null);
      S.settings.semilla = '2026-10-20'; await window.api.settings.set(S.settings);
    } catch (e) { console.warn('No se pudieron cargar los datos incluidos', e); }
  }
  if (!S.settings.datos16 && !S.history.colorloto.some(d => d.sorteo === 172)) {
    // único sorteo con colores verificado en prensa al crear la app (Blu Radio): sirve de ejemplo y se puede borrar
    addDraws('colorloto', [{ fecha: '2026-04-06', sorteo: 172, stages: [[2 * 7 + 5, 3 * 7 + 5, 0 * 7 + 4, 1 * 7 + 4, 4 * 7 + 4, 4 * 7 + 1]] }], 'prensa · Blu Radio');
  }
}
const saveParams = (g) => window.api.store.set('params-' + g, S.params[g]);
const saveHistory = (g) => window.api.store.set('history-' + g, { draws: S.history[g] });
let caseSaveT = {};
const saveCases = (g) => { clearTimeout(caseSaveT[g]); caseSaveT[g] = setTimeout(() => window.api.store.set('cases-' + g, { cases: S.cases[g] }), 600); };
const saveSettings = () => window.api.settings.set(S.settings);
const G = () => GAMES[S.game];
const stageDraws = (g, si) => S.history[g].filter(d => d.stages[si]).map(d => d.stages[si]);
function sortHistory(g) { S.history[g].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.sorteo || 0) - (b.sorteo || 0)); }
function addDraws(g, list, fuente) {
  let added = 0, dup = 0;
  const keyOf = (d) => d.sorteo ? 's' + d.sorteo : (d.fecha || '') + JSON.stringify(d.stages);
  const have = new Set(S.history[g].map(keyOf));
  for (const d of list) {
    if (!sorteoValido(g, d)) { dup++; continue; }
    const k = keyOf(d); if (have.has(k)) { dup++; continue; }
    have.add(k); S.history[g].push(Object.assign({ id: Math.random().toString(36).slice(2, 10), fuente }, d)); added++;
  }
  sortHistory(g); saveHistory(g); if (added) scheduleTrend(); return { added, dup };
}

/* ---------------- v1.6: datos verificados, pre-registro y clima real ---------------- */
async function migrar16() {
  let O; try { O = await (await fetch('data/oficial.json')).json(); } catch (e) { console.warn('No se pudo cargar el histórico oficial', e); return; }
  const informe = { fecha: new Date().toISOString(), fuente: O.fuente, descargado: O.descargado, juegos: {} };
  for (const g of GAME_IDS) {
    const off = (O.draws || {})[g]; if (!off || !off.length) continue;
    if (S.history[g].length) await window.api.store.set('respaldo-v1.5-history-' + g, { draws: S.history[g] });
    const { history, informe: inf } = conciliar(g, S.history[g], off);
    S.history[g] = history; saveHistory(g);
    inf.situaciones = recalificarSituaciones(g, S.sit[g] || [], history);
    if (inf.situaciones.erradas) await window.api.store.set('situaciones-' + g, S.sit[g]);
    inf.casos = recalificarCasos(g, S.cases[g] || [], history);
    if (inf.casos.cambian) await window.api.store.set('cases-' + g, { cases: S.cases[g] });
    // las élites del bucle apuntaban a sorteos con otro número o con balotas erradas: se descartan esas
    const st = S.ex[g];
    if (st && st.elites) { const malos = new Set([...inf.numeroCorregido.map(x => 's' + x.guardado), ...inf.noCoinciden.map(x => 's' + x.sorteo)]); for (const id of malos) { delete st.elites[id]; if (st.perTarget) delete st.perTarget[id]; } await window.api.store.set('explorador-' + g, st); }
    informe.juegos[g] = inf;
  }
  const porId = new Map(); for (const g of GAME_IDS) { for (const r of (S.sit[g] || [])) porId.set(r.id, r); for (const c of (S.cases[g] || [])) porId.set(c.id, c); }
  const ra = recalificarAvisos(S.notifs || [], n => { const r = porId.get(n.id); if (!r) return null; if (r.sim) return r.objetivoErrado ? r.hOficial : r.h; if (r.matches) { const m = r.matches.find(x => x.fecha === n.fecha) || r.matches[0]; return m ? m.hits : null; } return null; });
  informe.avisosInvalidados = ra.invalidados;
  await window.api.store.set('notificaciones', S.notifs);
  await window.api.store.set('migracion-1.6', informe); S.migracion = informe;
  S.settings.datos16 = DATOS_VER; S.settings.semilla = '2026-10-20'; await window.api.settings.set(S.settings);
  S.trend = null; scheduleTrend();
}
async function sha256(text) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
// Antes de cada sorteo se registra lo que dice cada modelo; cuando sale, se califica (e-valores).
async function registrarYCalificar() {
  for (const g of GAME_IDS) {
    const H = S.history[g].filter(d => d.sorteo && d.stages && d.stages[0]).sort((a, b) => a.sorteo - b.sorteo); if (H.length < 30) continue;
    const st = GAMES[g].stages[0], n = st.balls.length, k = st.draw, L = S.prereg[g] = S.prereg[g] || [];
    calificar(L, H, n, k);
    for (const r of L) if (r.resultado && r.resultado.fecha && r.tarde == null) r.tarde = r.creado > bogotaDate(r.resultado.fecha, DRAW_TIME[g]).toISOString();
    const ult = H[H.length - 1];
    if (!L.some(r => r.sorteo === ult.sorteo + 1)) { const p = prediccion(g, H, n, k, { siguiente: ult.sorteo + 1, basadoEn: ult.sorteo }); p.huella = await sha256(textoCanonico(p)); L.push(p); }
    if (L.length > 3000) L.splice(0, L.length - 3000);
    await window.api.store.set('preregistro-' + g, L);
  }
}
function resumenPrereg(g) { const st = GAMES[g].stages[0]; return calificar(S.prereg[g] || [], S.history[g].filter(d => d.sorteo), st.balls.length, st.draw); }
// Clima real a la hora de cada sorteo (Open-Meteo). Reemplaza las columnas aproximadas del Excel.
async function traerClima(onLog = () => { }) {
  const fechas = GAME_IDS.flatMap(g => S.history[g].map(d => d.fecha)), urls = planClima(fechas);
  const mapa = new Map();
  for (const u of urls) { onLog(`Pidiendo ${u.split('?')[0]} …`); try { const r = await window.api.net.text(u); const j = JSON.parse(r.text); if (j.error || r.status !== 200) onLog(`Open-Meteo respondió ${r.status}: ${j.reason || 'sin detalle'}`); else { const antes = mapa.size; leerClima(j, mapa); onLog(`${mapa.size - antes} horas leídas.`); } } catch (e) { onLog('No se pudo leer: ' + e.message); } }
  let n = 0;
  for (const g of GAME_IDS) {
    for (const d of S.history[g]) { const e = ambienteSorteo(mapa, d.fecha, DRAW_TIME[g]); if (!e) continue; if (d.env && !d.envExcel && /Excel/.test(d.env.fuente || 'Excel')) d.envExcel = d.env; d.env = Object.assign({ g: (d.env && d.env.g) || 9.7741 }, e); n++; }
    saveHistory(g);
  }
  onLog(`Listo: ${n} sorteos con temperatura, humedad y presión reales a la hora del sorteo.`);
  scheduleTrend(); return n;
}
function correccionesRows() {
  const M = S.migracion; if (!M) return [];
  const rows = [];
  for (const [g, inf] of Object.entries(M.juegos || {})) {
    for (const x of inf.numeroCorregido) rows.push([GAMES[g].name, 'Número de sorteo corregido', x.fecha || '', x.guardado ?? '', x.oficial, '', '', x.fuente]);
    for (const x of inf.duplicados) rows.push([GAMES[g].name, 'Duplicado quitado', x.fecha || '', x.guardadoComo ?? '', x.sorteo, '', '', x.fuente]);
    for (const x of inf.noCoinciden) rows.push([GAMES[g].name, 'No coincide con el oficial: ' + x.tipo, x.fecha || '', x.sorteo ?? '', '', x.guardado, x.oficial, x.fuente]);
    if (inf.completados) rows.push([GAMES[g].name, `Sorteos que faltaban, agregados desde baloto.com: ${inf.completados}`, '', '', '', '', '', 'baloto.com']);
  }
  return rows;
}
function verificacionRows() {
  const rows = [];
  for (const g of GAME_IDS) for (const r of (S.prereg[g] || [])) {
    const st = GAMES[g].stages[0], nm = (ks) => (ks || []).map(k => st.balls[k].name).join(' ');
    for (const [id, m] of Object.entries(r.modelos)) rows.push([GAMES[g].name, r.sorteo, r.creado, r.huella || '', id, nm(m.top), r.resultado ? r.resultado.fecha : 'pendiente', r.resultado ? nm(r.resultado.real) : '', r.resultado ? r.resultado.aciertos[id] : '', r.resultado ? +(+r.resultado.factor[id]).toFixed(4) : '', r.tarde ? 'registrado tras la hora del sorteo (sin conocer el resultado)' : '']);
  }
  return rows;
}

/* ---------------- balotas en HTML ---------------- */
function ballHTML(g, si, key, sm) {
  const b = GAMES[g].stages[si].balls[key]; if (!b) return '';
  return `<span class="ball${sm ? ' sm' : ''}" style="background:${b.hex};color:${b.text}" title="${esc(b.name)}">${b.label}</span>`;
}
function drawHTML(g, stages, sm = true) {
  return `<span class="balls">${stages.map((s, si) => (si ? '<span class="plus">+</span>' : '') + s.map(k => ballHTML(g, si, k, sm)).join('')).join('')}</span>`;
}

/* ---------------- encabezado y navegación ---------------- */
function renderGames() {
  $('games').innerHTML = GAME_IDS.map(g => `<button role="tab" aria-selected="${g === S.game}" data-g="${g}">${GAMES[g].name}</button>`).join('');
  $('games').querySelectorAll('button').forEach(b => b.onclick = () => { S.game = b.dataset.g; renderGames(); onGameChange(); });
  const g = G();
  $('gameInfo').textContent = `${g.rules} · ${g.days} · 1 en ${jackpotOdds(g).toLocaleString('es-CO')} para el premio mayor · ${S.history[S.game].length} sorteos en el histórico`;
}
let currentView = 'sorteo';
document.querySelectorAll('.rail button[data-view]').forEach(b => b.onclick = () => showView(b.dataset.view));
function showView(v) {
  currentView = v;
  document.querySelectorAll('.rail button[data-view]').forEach(x => x.classList.toggle('on', x.dataset.view === v));
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
  ({ sorteo: () => machine && machine.resize(), historico: renderHistory, analisis: renderAnalysis, prediccion: renderPrediction, calib: renderCalib, explorador: renderExplorer, casos: renderCases, backtest: renderBacktest, agente: renderAgent, config: renderConfig })[v]();
}
function onGameChange() {
  renderParams(); replay = null; startDraw(Math.floor(Math.random() * 1e9));
  if (currentView !== 'sorteo') showView(currentView);
}

/* ---------------- parámetros ---------------- */
const PSPEC = [
  ['Máquina', [
    ['jetU', 'Velocidad del soplador', 4, 30, 0.5, 1, 'm/s'], ['jetD', 'Boca del soplador', 0.04, 0.2, 0.005, 100, 'cm'],
    ['U', 'Recirculación (vórtice)', 0, 8, 0.1, 1, 'm/s'], ['swirl', 'Giro del aire', 0, 12, 0.5, 1, 'rad/s'], ['ti', 'Turbulencia', 0, 0.8, 0.01, 100, '%'],
    ['suctS', 'Aire dentro del tubo de succión', 2, 25, 0.5, 1, 'm/s'], ['tubeR', 'Radio interior del tubo', 0.022, 0.09, 0.001, 1000, 'mm', 1], ['tMix', 'Mezcla antes de abrir', 0.3, 60, 0.1, 1, 's'], ['tGap', 'Pausa entre balotas', 1, 8, 0.1, 1, 's'],
    ['voidage', 'Arrastre en suspensión densa (1 = sí)', 0, 1, 1, 1, '']]],
  ['Carga de balotas', [['loadGap', 'Intervalo al verter', 0.02, 0.3, 0.01, 1, 's', 1]]],
  ['Balotas', [
    ['Rb', 'Radio', 0.015, 0.03, 0.0005, 1000, 'mm', 1], ['mass', 'Masa nominal', 0.0015, 0.01, 0.0001, 1000, 'g', 1], ['massTol', 'Tolerancia de masa (σ)', 0, 3, 0.05, 1, '%', 1],
    ['e', 'Restitución entre balotas', 0.3, 0.95, 0.01, 1, ''], ['ew', 'Restitución con la pared', 0.3, 0.95, 0.01, 1, ''], ['mu', 'Fricción de contacto', 0, 0.6, 0.01, 1, '']]],
  ['Ambiente', [
    ['alt', 'Altitud', 0, 4500, 10, 1, 'm'], ['tempC', 'Temperatura', -10, 40, 0.5, 1, '°C'], ['RH', 'Humedad relativa', 0, 100, 1, 1, '%'],
    ['lat', 'Latitud', -60, 60, 0.01, 1, '°'], ['moonElev', 'Elevación de la Luna', -90, 90, 1, 1, '°'], ['moonAz', 'Azimut de la Luna', 0, 360, 1, 1, '°']]],
];
const PBOUNDS = Object.fromEntries(PSPEC.flatMap(([, it]) => it.map(([k, , mn, mx]) => [k, [mn, mx]])));

// Geometría de cada máquina (cámara cilíndrica o esférica, tubo de succión). Se guarda por etapa en params.geom.
let geomStage = 0;
const GSPEC = [['Rc', 'Radio interior', 0.12, 0.40, 0.005, 100, 'cm'], ['Hc', 'Altura interior (cilindro)', 0.3, 1.0, 0.01, 100, 'cm'], ['tubeDepth', 'Profundidad del tubo desde la tapa', 0.4, 0.85, 0.01, 100, '%']];
function geomGroup() {
  const g = G(); if (geomStage >= g.stages.length) geomStage = 0;
  const st = g.stages[geomStage], ep = stageParams(S.params[S.game], st);
  let h = `<div class="pgroup"><h3>Cámara</h3>`;
  if (g.stages.length > 1) h += `<label class="ctl" for="gm_stage"><span class="r"><span>Máquina</span></span><select id="gm_stage">${g.stages.map((s, i) => `<option value="${i}" ${i === geomStage ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>`;
  h += `<label class="ctl reset" for="gm_chamber"><span class="r"><span>Forma</span></span><select id="gm_chamber"><option value="cilindro" ${ep.chamber === 'cilindro' ? 'selected' : ''}>Cilindro</option><option value="esfera" ${ep.chamber === 'esfera' ? 'selected' : ''}>Esfera</option></select></label>`;
  for (const [k, lab, mn, mx, stp, sc, unit] of GSPEC) {
    if (k === 'Hc' && ep.chamber !== 'cilindro') continue;
    const v = +(ep[k] * sc).toFixed(4);
    h += `<label class="ctl reset" for="gm_${k}"><span class="r"><span>${lab}</span><output id="go_${k}">${dec(v, 0)} ${unit}</output></span><input type="range" id="gm_${k}" min="${mn * sc}" max="${mx * sc}" step="${stp * sc}" value="${v}"></label>`;
  }
  const top = ep.chamber === 'cilindro' ? ep.Hc : 2 * ep.Rc;
  h += `<div class="hint">Boca del tubo a ${dec((1 - ep.tubeDepth) * top * 100, 1)} cm del fondo · tubo de ${dec(ep.tubeR * 200, 1)} cm de diámetro (${dec(ep.tubeR / ep.Rb, 1)}× la balota). Los fabricantes no publican medidas: son valores típicos, ajústalos si conoces los reales.</div></div>`;
  return h;
}
function wireGeom() {
  const g = G(), st = g.stages[geomStage], p = S.params[S.game];
  const set = (k, v) => { p.geom = p.geom || {}; p.geom[st.id] = Object.assign({}, p.geom[st.id] || {}, { [k]: v }); saveParams(S.game); };
  if ($('gm_stage')) $('gm_stage').onchange = (e) => { geomStage = +e.target.value; renderParams(); };
  $('gm_chamber').onchange = (e) => { set('chamber', e.target.value); renderParams(); };
  for (const [k, , , , , sc, unit] of GSPEC) if ($('gm_' + k)) $('gm_' + k).oninput = (e) => { const v = +e.target.value; set(k, v / sc); $('go_' + k).textContent = `${dec(v, 0)} ${unit}`; };
}
function renderParams() {
  const p = S.params[S.game];
  let h = `<div class="pgroup"><h3>Juego</h3><div class="hint">${esc(G().rules)}</div></div>` + geomGroup();
  for (const [grp, items] of PSPEC) {
    h += `<div class="pgroup"><h3>${grp}</h3>`;
    if (grp === 'Carga de balotas') h += `<label class="ctl reset" for="pm_loadMode"><span class="r"><span>Forma de ingreso</span></span><select id="pm_loadMode"><option value="vertido">Vertidas una a una, orden aleatorio</option><option value="uniforme">Posición aleatoria directa</option></select></label>`;
    for (const [k, lab, mn, mx, st, sc, unit, reset] of items) {
      const v = +(p[k] * sc).toFixed(6);
      h += `<label class="ctl${reset ? ' reset' : ''}" for="pm_${k}"><span class="r"><span>${lab}</span><output id="po_${k}">${dec(v, st * sc < 1 ? 2 : 0)} ${unit}</output></span><input type="range" id="pm_${k}" min="${mn * sc}" max="${mx * sc}" step="${st * sc}" value="${v}"></label>`;
    }
    if (grp === 'Ambiente') h += `<div class="derived" id="derived"></div>`;
    h += '</div>';
  }
  const mo = Object.keys(p.massOffsets || {}).length;
  h += `<div class="pgroup"><h3>Masas por balota</h3><div class="hint">${mo ? `${mo} balotas con masa ajustada desde el análisis del histórico.` : 'Todas con masa nominal ± tolerancia.'}</div>${mo ? '<button id="pmClearMass">Quitar ajustes de masa</button>' : ''}<div class="hint">↻ Se aplica en el próximo sorteo. El resto cambia en vivo.</div><button id="pmReset">Restaurar valores por defecto</button></div>`;
  $('paramsPanel').innerHTML = h;
  wireGeom();
  $('pm_loadMode').value = p.loadMode;
  $('pm_loadMode').onchange = (e) => { p.loadMode = e.target.value; saveParams(S.game); };
  for (const [, items] of PSPEC) for (const [k, , , , st, sc, unit] of items) {
    $('pm_' + k).oninput = (e) => {
      const v = +e.target.value; p[k] = v / sc; $('po_' + k).textContent = `${dec(v, st * sc < 1 ? 2 : 0)} ${unit}`;
      if (sim && !replay) sim.setParams({ [k]: p[k] }); updateDerived(); saveParams(S.game);
    };
  }
  if ($('pmClearMass')) $('pmClearMass').onclick = () => { p.massOffsets = {}; saveParams(S.game); renderParams(); };
  $('pmReset').onclick = () => { S.params[S.game] = Object.assign({}, DEFAULT_PARAMS); saveParams(S.game); renderParams(); };
  updateDerived();
}
function updateDerived() {
  const f = forceTable(S.params[S.game]), E = f.env;
  if ($('derived')) $('derived').innerHTML = `<div><span>Densidad del aire</span>${dec(E.rho, 3)} kg/m³</div><div><span>Presión</span>${dec(E.P / 1000, 1)} kPa</div><div><span>Gravedad local</span>${dec(E.g, 4)} m/s²</div><div><span>Vel. terminal balota</span>${dec(f.vt, 1)} m/s</div>`;
}

/* ---------------- sorteo 3D ---------------- */
let machine = null, sim = null, stageIdx = 0, running = true, speed = 1, seed = 0, replay = null, stageWait = 0, finished = false;
const PH = { carga: 'Carga', reposo: 'Reposo', mezcla: 'Mezcla', succion: 'Succión abierta', valvula: 'Válvula cerrada', fin: 'Etapa completa' };
const curParams = () => replay ? replay.params : S.params[S.game];
function startDraw(s) {
  seed = s >>> 0; $('seed').value = seed; stageIdx = 0; finished = false; $('results').innerHTML = '';
  startStage(false);
}
function startStage(keep) {
  const g = G(), st = g.stages[stageIdx];
  sim = createSim(stageParams(curParams(), st), st, (seed * 31 + stageIdx * 7919) >>> 0);
  machine.setStage(st, sim, keep); machine.speed = speed;
  $('stageName').textContent = g.stages.length > 1 ? `Máquina ${stageIdx + 1}: ${st.label}` : '';
  renderResults();
}
function renderResults() {
  const g = G(); let h = '';
  g.stages.forEach((st, si) => {
    const drawn = si < stageIdx ? (renderResults.prev[si] || []) : si === stageIdx && sim ? sim.drawn : [];
    for (let i = 0; i < st.draw; i++) {
      const d = drawn[i];
      h += d ? `<div class="res-slot">${ballHTML(S.game, si, d.key)}<small>${dec(d.t, 1)} s</small></div>` : `<div class="res-slot"><span class="ball" style="background:transparent;border:1px dashed var(--line);box-shadow:none;color:var(--faint)">${i + 1}</span><small>${si ? st.label : '—'}</small></div>`;
    }
  });
  if (finished) h += matchPanel();
  $('results').innerHTML = h;
  if ($('saveCase')) $('saveCase').onclick = () => { saveCurrentCase('manual'); };
}
renderResults.prev = [];
function currentStages() { const g = G(); return g.stages.map((_, si) => si < stageIdx || (si === stageIdx && sim) ? (si === stageIdx ? sim.drawn : renderResults.prev[si] || []).map(d => d.key) : []); }
function matchesFor(stages) {
  const s0 = new Set(stages[0]); const out = [];
  for (const d of S.history[S.game]) { const h = d.stages[0].filter(k => s0.has(k)).length; const sup = stages[1] && d.stages[1] ? stages[1][0] === d.stages[1][0] : null; out.push({ d, h, sup }); }
  return out.sort((a, b) => b.h - a.h || (b.sup ? 1 : 0) - (a.sup ? 1 : 0));
}
function matchPanel() {
  const st = currentStages(), m = matchesFor(st), best = m[0];
  if (!best) return `<div class="res-match">Sin histórico para comparar. Carga sorteos reales en Histórico.</div>`;
  return `<div class="res-match"><b>Mejor coincidencia con un sorteo real:</b> ${best.h} de ${G().stages[0].draw}${best.sup ? ' + Superbalota' : ''} con el sorteo ${best.d.sorteo || ''} (${best.d.fecha || 'sin fecha'}) ${drawHTML(S.game, best.d.stages)}<div class="row"><button id="saveCase">Guardar como caso de estudio</button>${replay ? '<span class="hint">Reproducción de un caso guardado</span>' : ''}</div></div>`;
}
function autoSave3D() {
  if (replay) return;
  const st = currentStages(), m = matchesFor(st);
  if (m[0] && m[0].h >= ((S.settings.minHits || {})[S.game] ?? DEFAULT_MIN_HITS[S.game])) saveCurrentCase('3D');
}
function saveCurrentCase(tag = 'manual') {
  const st = currentStages(), m = matchesFor(st).slice(0, 10).filter(x => x.h > 0);
  const c = { id: `${S.game}-${seed}-${Date.now().toString(36)}`, creado: new Date().toISOString(), tag, seed, params: Object.assign({}, curParams()), stages: st, matches: m.map(x => ({ drawId: x.d.id, fecha: x.d.fecha, sorteo: x.d.sorteo, hits: x.h, super: x.sup })), best: m[0] ? m[0].h : 0 };
  addCase(S.game, c); if (tag === 'manual') toast('Caso guardado en <b>Casos guardados</b>.');
}
let lastT = 0;
function frame(now) {
  const el = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0); lastT = now;
  if (sim && running) {
    if (!sim.done) { const n = Math.max(1, Math.round(el * speed / sim.p.dt)); for (let i = 0; i < n && !sim.done; i++) sim.step(sim.p.dt); }
    else if (!finished) {
      stageWait += el;
      if (stageWait > 1.2) {
        stageWait = 0; renderResults.prev[stageIdx] = sim.drawn.slice();
        if (stageIdx + 1 < G().stages.length) { stageIdx++; startStage(true); }
        else { finished = true; renderResults(); autoSave3D(); }
      }
    }
    if (sim.drawn.length !== frame.nd) { frame.nd = sim.drawn.length; renderResults(); }
  }
  if (machine && currentView === 'sorteo') {
    machine.update(running ? el : 0); machine.render();
    if (sim) {
      $('clock').textContent = dec(sim.t, 2);
      const ph = sim.phase(); const pe = $('phase'); if (pe.dataset.s !== ph) { pe.dataset.s = ph; pe.textContent = PH[ph]; }
      const E = sim.env; $('hudSub').textContent = `ρ aire ${dec(E.rho, 3)} kg/m³ · g ${dec(E.g, 4)} m/s² · ${sim.N} balotas · semilla ${seed}${replay ? ' · caso ' + replay.id : ''}${sim.pending ? ` · por ingresar: ${sim.pending}` : ''}`;
    }
  }
  requestAnimationFrame(frame);
}
$('bNew').onclick = () => { replay = null; renderResults.prev = []; startDraw(Math.floor(Math.random() * 1e9)); };
$('bSame').onclick = () => { renderResults.prev = []; startDraw(+$('seed').value || 0); };
$('seed').onchange = () => { renderResults.prev = []; startDraw(+$('seed').value || 0); };
$('bPause').onclick = () => { running = !running; $('bPause').textContent = running ? 'Pausar' : 'Continuar'; };
$('speed').onchange = (e) => { speed = +e.target.value; if (machine) machine.speed = speed; };
$('air').onchange = (e) => { machine.showAir = e.target.checked; };
document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => machine.view(b.dataset.cam));

/* ---------------- histórico ---------------- */
const PASTE_HINT = {
  colorloto: 'Un sorteo por línea: fecha, número de sorteo y las 6 balotas como número y color. Ej.: 2026-04-06, 172, 6 rojo, 6 verde, 5 amarillo, 5 azul, 5 blanco, 2 blanco',
  baloto: 'Un sorteo por línea: fecha, número de sorteo, 5 números y la Superbalota al final. Ej.: 2026-10-19, 2724, 6 19 20 25 28, 4',
  revancha: 'Un sorteo por línea: fecha, número de sorteo, 5 números y la Superbalota al final. Ej.: 2026-10-19, 2724, 2 3 14 38 40, 13',
  miloto: 'Un sorteo por línea: fecha, número de sorteo y los 5 números. Ej.: 2026-08-18, 512, 4 11 19 27 35',
};
function parseText(g, text) {
  const ok = [], bad = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || /^\s*#/.test(line) || /^fecha\s*[,;]/i.test(line)) return;
    const fecha = extractDate(line);
    const sm = line.match(/sorteo\s*(\d+)/i) || line.replace(/\b\d{4}[-\/]\d{1,2}[-\/]\d{1,2}\b/, '').match(/^\s*[,;]?\s*(\d{2,5})\s*[,;]/);
    const r = parseDrawLine(GAMES[g], line.replace(/sorteo\s*\d+/i, ''));
    if (r) ok.push({ fecha, sorteo: sm ? +sm[1] : null, stages: r.stages }); else bad.push(i + 1);
  });
  return { ok, bad };
}
function renderHistory() {
  const g = S.game, H = S.history[g];
  $('histLead').textContent = `${GAMES[g].name}: ${H.length} sorteos. ${H.length < 30 ? 'Con menos de 30 sorteos las pruebas estadísticas no tienen potencia.' : ''}`;
  $('pasteHint').textContent = PASTE_HINT[g];
  if ($('dataQuality')) $('dataQuality').innerHTML = calidadHTML(g);
  $('hPaste').placeholder = PASTE_HINT[g].split('Ej.: ')[1];
  const rows = [...H].reverse().slice(0, 1500);
  $('histTable').innerHTML = `<tr><th>Fecha</th><th>Sorteo</th><th>Balotas</th><th>Fuente</th><th></th></tr>` +
    (rows.length ? rows.map(d => `<tr><td class="mono">${d.fecha || '—'}</td><td class="n">${d.sorteo || '—'}</td><td>${drawHTML(g, d.stages)}</td><td class="hint">${esc(d.fuente || '')}</td><td><button data-del="${d.id}">Quitar</button></td></tr>`).join('')
      : `<tr><td colspan="5"><div class="empty">Sin sorteos. Descárgalos desde baloto.com, pega una lista o importa un CSV.</div></td></tr>`);
  $('histTable').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (b.dataset.confirm) { S.history[g] = S.history[g].filter(d => d.id !== b.dataset.del); saveHistory(g); renderHistory(); renderGames(); }
    else { b.dataset.confirm = 1; b.textContent = '¿Quitar?'; b.classList.add('danger'); }
  });
}
$('hAdd').onclick = () => {
  const { ok, bad } = parseText(S.game, $('hPaste').value);
  const r = addDraws(S.game, ok, 'manual');
  $('hMsg').textContent = `${r.added} agregados${r.dup ? `, ${r.dup} repetidos` : ''}${bad.length ? `. Líneas no reconocidas: ${bad.slice(0, 12).join(', ')}${bad.length > 12 ? '…' : ''}` : ''}.`;
  if (r.added) $('hPaste').value = ''; renderHistory(); renderGames();
};
$('hExcel').onclick = async () => {
  const files = await window.api.excel.open(); if (!files) return;
  const lines = $('syncLines'); lines.innerHTML = '';
  const log = (m) => lines.insertAdjacentHTML('beforeend', `<div>${m}</div>`);
  for (const f of files) {
    const r = importWorkbook(f.sheets, f.name);
    log(`<b>${esc(f.name)}</b>`);
    for (const g of GAME_IDS) {
      if (!r.draws[g].length) continue;
      const a = addDraws(g, r.draws[g], null), sm = r.summary[g];
      log(`${GAMES[g].name}: ${a.added} nuevos, ${a.dup} ya estaban · sorteos ${sm.desde}–${sm.hasta}${sm.faltantes_en_el_rango ? ` · faltan ${sm.faltantes_en_el_rango} en ese rango` : ' · completo'} · ${sm.con_ambiente} con temperatura y presión`);
    }
    const inval = r.report.flatMap(x => x.invalidas); if (inval.length) log(`<span class="warn">Filas no válidas: ${esc(inval.slice(0, 15).join(', '))}${inval.length > 15 ? '…' : ''}</span>`);
    if (!r.report.length) log('<span class="warn">No se reconoció ninguna hoja. Se esperan columnas como N° Sorteo, Fecha y B1…B5 / M1…M5 / n1, color_1….</span>');
  }
  renderHistory(); renderGames();
};
$('hFile').onclick = async () => {
  const f = await window.api.file.open(); if (!f) return;
  let list;
  if (f.name.endsWith('.json')) { try { const j = JSON.parse(f.text); list = (j.draws || j).filter(d => d.stages); } catch { toast('El JSON no tiene el formato esperado.'); return; } }
  else list = parseText(S.game, f.text).ok;
  const r = addDraws(S.game, list, f.name); toast(`${r.added} sorteos importados de ${esc(f.name)}${r.dup ? ` (${r.dup} repetidos)` : ''}.`); renderHistory(); renderGames();
};
$('hExport').onclick = async () => {
  const g = S.game, gm = GAMES[g];
  const lines = ['fecha,sorteo,' + gm.stages.map(s => Array.from({ length: s.draw }, (_, i) => `${s.id}${i + 1}`).join(',')).join(',')];
  for (const d of S.history[g]) lines.push([d.fecha || '', d.sorteo || '', ...d.stages.flatMap((s, si) => s.map(k => gm.stages[si].balls[k].name))].join(','));
  const p = await window.api.file.save(`historico-${g}.csv`, lines.join('\n')); if (p) toast('Exportado a ' + esc(p));
};
$('hClearSrc').onclick = () => { const n = S.history[S.game].length; S.history[S.game] = S.history[S.game].filter(d => d.fuente !== 'agente'); saveHistory(S.game); toast(`${n - S.history[S.game].length} sorteos del agente quitados.`); renderHistory(); renderGames(); };
let syncSignal = null;
$('hSync').onclick = async () => {
  if (syncSignal) { syncSignal.stop = true; return; }
  const g = S.game; syncSignal = {}; $('hSync').textContent = 'Detener descarga';
  const lines = $('syncLines'); lines.innerHTML = '';
  const log = (m) => { lines.insertAdjacentHTML('beforeend', `<div>${esc(m)}</div>`); lines.scrollTop = 1e9; };
  try {
    const r = await syncGame(g, S.history[g], { sources: S.settings.sources, maxPages: +$('hPages').value || 3, onLog: log, aiExtract: aiReady() ? aiExtract : null, signal: syncSignal });
    const a = addDraws(g, r.added, null);
    log(`Listo: ${a.added} sorteos nuevos, ${r.failed.length} no se pudieron leer.`);
    await registrarYCalificar();
    if (r.failed.length && !aiReady()) log('Configura un motor de IA para leer las páginas que la lectura automática no entiende.');
  } catch (e) { log('Error: ' + e.message); }
  syncSignal = null; $('hSync').textContent = 'Descargar desde baloto.com'; renderHistory(); renderGames();
};
// Verificación completa: recorre todos los listados oficiales y concilia lo guardado con lo publicado
$('hVerify').onclick = async () => {
  if (syncSignal) return toast('Espera a que termine la descarga en curso.');
  const btn = $('hVerify'); btn.disabled = true; syncSignal = {};
  const lines = $('syncLines'); lines.innerHTML = '';
  const log = (m) => { lines.insertAdjacentHTML('beforeend', `<div>${esc(m)}</div>`); lines.scrollTop = 1e9; };
  const informe = Object.assign({}, S.migracion || {}, { fecha: new Date().toISOString(), fuente: 'baloto.com (verificación completa desde la app)', juegos: Object.assign({}, (S.migracion || {}).juegos || {}) });
  for (const g of GAME_IDS) {
    if (syncSignal.stop) break;
    log(`— ${GAMES[g].name}: leyendo todos los listados…`);
    try {
      const r = await syncGame(g, [], { sources: S.settings.sources, todas: true, onLog: () => { }, signal: syncSignal });
      if (!r.leidos.length) { log(`${GAMES[g].name}: no se pudo leer el listado (¿cambió la página?).`); continue; }
      const off = [...new Map(r.leidos.map(d => [d.sorteo, d])).values()];
      const { history, informe: inf } = conciliar(g, S.history[g], off);
      await window.api.store.set('respaldo-verificacion-history-' + g, { draws: S.history[g] });
      S.history[g] = history; saveHistory(g);
      inf.situaciones = recalificarSituaciones(g, S.sit[g] || [], history); if (inf.situaciones.erradas) window.api.store.set('situaciones-' + g, S.sit[g]);
      inf.casos = recalificarCasos(g, S.cases[g] || [], history); if (inf.casos.cambian) window.api.store.set('cases-' + g, { cases: S.cases[g] });
      informe.juegos[g] = inf; log(resumenConciliacion(inf));
    } catch (e) { log(`${GAMES[g].name}: error ${e.message}`); }
  }
  S.migracion = informe; await window.api.store.set('migracion-1.6', informe);
  syncSignal = null; btn.disabled = false; await registrarYCalificar(); scheduleTrend(); renderHistory(); renderGames();
};
$('hClima').onclick = async () => {
  const btn = $('hClima'); btn.disabled = true;
  const lines = $('syncLines'); lines.innerHTML = '';
  const log = (m) => { lines.insertAdjacentHTML('beforeend', `<div>${esc(m)}</div>`); lines.scrollTop = 1e9; };
  try { await traerClima(log); } catch (e) { log('Error: ' + e.message); }
  btn.disabled = false; renderHistory();
};
function calidadHTML(g) {
  const M = S.migracion, inf = M && M.juegos && M.juegos[g], H = S.history[g];
  const conClima = H.filter(d => d.env && /Open-Meteo/.test(d.env.fuente || '')).length, conExcel = H.filter(d => d.env && !/Open-Meteo/.test(d.env.fuente || '')).length;
  let h = `<div class="card"><h3>Calidad de los datos · ${GAMES[g].name}</h3>`;
  if (inf) {
    h += `<p>${esc(resumenConciliacion(inf))}</p>`;
    const det = [];
    if (inf.numeroCorregido.length) det.push(`<b>Número de sorteo corregido</b> (${inf.numeroCorregido.length}): ${inf.numeroCorregido.slice(0, 12).map(x => `${x.guardado ?? '—'} → ${x.oficial}`).join(', ')}${inf.numeroCorregido.length > 12 ? '…' : ''}`);
    if (inf.duplicados.length) det.push(`<b>Duplicados quitados</b>: ${inf.duplicados.map(x => x.sorteo).join(', ')}`);
    if (inf.noCoinciden.length) { const tipos = {}; inf.noCoinciden.forEach(x => { tipos[x.tipo] = (tipos[x.tipo] || 0) + 1; }); det.push(`<b>No coincidían con el oficial</b> (${inf.noCoinciden.length}): ${Object.entries(tipos).map(([t, c]) => `${c} con ${t}`).join(' · ')}. Ejemplos: ${inf.noCoinciden.slice(0, 4).map(x => `sorteo ${x.sorteo} (${x.fecha})`).join(', ')}`); }
    if (inf.situaciones && inf.situaciones.erradas) det.push(`<b>Bucle de situaciones</b>: ${inf.situaciones.erradas} situaciones se habían comparado con un sorteo mal registrado; ${inf.situaciones.bajan} bajan de aciertos con el oficial (quedan marcadas).`);
    if (det.length) h += `<ul class="hint">${det.map(x => `<li>${x}</li>`).join('')}</ul>`;
    h += `<p class="hint">Verificado contra ${esc(M.fuente || 'baloto.com')} · ${new Date(M.fecha).toLocaleString('es-CO')} · lo anterior quedó respaldado en la carpeta de datos.</p>`;
  } else h += `<p class="hint">Aún no se ha verificado contra la fuente oficial. Usa «Verificar todo contra baloto.com».</p>`;
  h += `<p class="hint">Ambiente por sorteo: ${conClima} con clima real (Open-Meteo, hora del sorteo) · ${conExcel} con valores aproximados del Excel · ${H.length - conClima - conExcel} sin dato.</p></div>`;
  return h;
}
async function aiExtract(snippet, g, n) {
  const gm = GAMES[g];
  const fmt = g === 'colorloto' ? '{"fecha":"AAAA-MM-DD","balotas":[{"numero":1-7,"color":"amarillo|azul|rojo|verde|blanco|negro"}×6]}' : `{"fecha":"AAAA-MM-DD","numeros":[${gm.stages[0].draw} enteros]${gm.stages[1] ? ',"superbalota":entero' : ''}}`;
  const j = await askJSON(aiCfg(), 'Extraes resultados oficiales de lotería de fragmentos HTML. Responde solo JSON. Si un dato no está, usa null. No inventes.', `Sorteo ${n} de ${gm.name}. Formato: ${fmt}\n\nHTML:\n${snippet.slice(0, 12000)}`);
  if (g === 'colorloto') {
    const CI = { amarillo: 0, azul: 1, rojo: 2, verde: 3, blanco: 4, negro: 5 };
    const keys = (j.balotas || []).map(b => CI[String(b.color).toLowerCase()] * 7 + (+b.numero) - 1);
    if (keys.length !== 6 || keys.some(k => isNaN(k) || k < 0 || k > 41)) return null;
    return { fecha: j.fecha, stages: [keys] };
  }
  const main = (j.numeros || []).map(x => +x - 1); if (main.length !== gm.stages[0].draw) return null;
  return { fecha: j.fecha, stages: gm.stages[1] ? [main, [+j.superbalota - 1]] : [main] };
}

/* ---------------- Monte Carlo ---------------- */
function runMC(g, n, params, { onProg, tag = 'mc', seed0, envList = null } = {}) {
  return new Promise((resolve) => {
    const w = new Worker('mc-worker.js', { type: 'module' });
    const minHits = (S.settings.minHits || {})[g] ?? DEFAULT_MIN_HITS[g];
    let saved = 0;
    w.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'prog') { if (d.case) { addCase(g, d.case); saved++; } onProg && onProg(d, saved); }
      if (d.type === 'done') { w.terminate(); recordSearch(g, d); resolve(Object.assign(d, { saved, params, tag, at: new Date().toISOString() })); }
    };
    w.onerror = (e) => { w.terminate(); resolve({ error: e.message || 'Error en el cálculo' }); };
    runMC.active = w;
    w.postMessage({ type: 'mc', game: g, params: JSON.parse(JSON.stringify(params)), seed0: seed0 ?? Math.floor(Math.random() * 1e9), n, real: S.history[g], minHits, tag, envList });
  });
}
function addCase(g, c) {
  const L = S.cases[g]; L.unshift(c);
  if (L.length > 2000) { L.sort((a, b) => b.best - a.best || b.creado.localeCompare(a.creado)); L.length = 2000; }
  saveCases(g);
  if (c.best >= notifyFrom(g)) queueNotify(g, c);
}

/* ---------------- avisos de coincidencias ---------------- */
// por defecto se avisa solo con coincidencias poco frecuentes: 5 de 6 en ColorLoto y 5 de 5 en los demás
const DEFAULT_NOTIFY = { colorloto: 5, baloto: 5, revancha: 5, miloto: 5 };
const notifyFrom = (g) => (S.settings.notifyFrom || {})[g] ?? DEFAULT_NOTIFY[g];
function paramLine(p, amb, g = S.game) {
  const sp = stageParams(p || {}, GAMES[g].stages[0]);
  const geo = sp.chamber === 'cilindro' ? `cilindro Ø${dec(sp.Rc * 200, 0)}×${dec(sp.Hc * 100, 0)} cm` : `esfera Ø${dec(sp.Rc * 200, 0)} cm`;
  const a = amb || {};
  return `${geo}, tubo al ${dec(sp.tubeDepth * 100, 0)} %, soplador ${dec(sp.jetU, 1)} m/s (boca ${dec(sp.jetD * 100, 0)} cm), turbulencia ${dec(sp.ti * 100, 0)} %, mezcla ${dec(sp.tMix, 1)} s, balota ${dec(sp.mass * 1000, 2)} g${a.tempC != null ? `, ${dec(a.tempC, 1)} °C` : `, ${dec(sp.tempC, 1)} °C`}${a.presKPa ? `, ${dec(a.presKPa, 2)} kPa` : ''}`;
}
let notifyQueue = [], notifyTimer = null, lastNotify = 0;
function queueNotify(g, c) {
  const m = c.matches[0] || {}, k = GAMES[g].stages[0].draw;
  const item = { id: c.id, g, juego: GAMES[g].name, at: new Date().toISOString(), aciertos: c.best, de: k, super: !!m.super, sorteo: m.sorteo, fecha: m.fecha, seed: c.seed, params: paramLine(c.params, c.ambiente, g), origen: c.tag };
  S.notifs.unshift(item); if (S.notifs.length > 500) S.notifs.length = 500; window.api.store.set('notificaciones', S.notifs);
  notifyQueue.push(item);
  const wait = Math.max(0, 45000 - (Date.now() - lastNotify));
  clearTimeout(notifyTimer); notifyTimer = setTimeout(flushNotify, wait);
  if (currentView === 'casos') renderCases();
}
function flushNotify() {
  if (!notifyQueue.length) return;
  const q = notifyQueue; notifyQueue = []; lastNotify = Date.now();
  const best = q.slice().sort((a, b) => b.aciertos - a.aciertos || (b.super ? 1 : 0) - (a.super ? 1 : 0))[0];
  const title = q.length === 1 ? `Coincidencia en ${best.juego}: ${best.aciertos} de ${best.de}${best.super ? ' + Superbalota' : ''}` : `${q.length} coincidencias nuevas con sorteos reales`;
  const body = `Mejor: ${best.juego} ${best.aciertos}/${best.de}${best.super ? ' + SB' : ''} con el sorteo ${best.sorteo || '—'} (${best.fecha || 's/f'}). Semilla ${best.seed}. ${best.params}.`;
  toast(`<b>${esc(title)}</b><br>${esc(body)}`, 9000);
  if (S.settings.desktopNotify !== false) window.api.notify(title, body, 'casos').catch(() => { });
}
window.api.onNav((v) => showView(v));

/* ---------------- búsqueda continua de coincidencias ---------------- */
let bg = { on: false, idx: 0, current: null, msg: '' };
function recordSearch(g, r) {
  if (!r || !r.hitDist) return;
  const s = S.search[g] = S.search[g] || { sims: 0, best: [] };
  r.hitDist.forEach((c, i) => { s.best[i] = (s.best[i] || 0) + c; }); s.sims += r.hitDist.reduce((a, b) => a + b, 0);
  s.reales = S.history[g].length; window.api.store.set('busqueda', S.search);
}
async function bgLoop() {
  while (bg.on) {
    const games = (S.settings.bg.games || []).filter(g => S.history[g].length);
    if (!games.length) { bg.on = false; bg.msg = 'Elige al menos un juego con histórico.'; break; }
    const g = games[bg.idx++ % games.length]; bg.current = g;
    if (currentView === 'casos') renderCases();
    await runMC(g, S.settings.bg.batch || 40, S.params[g], { tag: 'busqueda', envList: realEnvList(g), onProg: (d, saved) => { bg.msg = `${GAMES[g].name}: ${d.i} de ${d.n} en este lote · ${saved} casos nuevos`; const el = $('bgMsg'); if (el) el.textContent = bg.msg; } });
  }
  bg.current = null; if (currentView === 'casos') renderCases();
}
// Referencia exacta del azar: 100.000 combinaciones aleatorias comparadas con el mismo histórico (se recalcula si cambia).
const chanceCache = {};
function chanceRef(g) {
  const st = GAMES[g].stages[0], n = st.balls.length, k = st.draw, D = S.history[g].length, key = `${g}:${D}`;
  if (chanceCache[key]) return chanceCache[key];
  const real = S.history[g].map(d => { const m = new Uint8Array(n); d.stages[0].forEach(x => { m[x] = 1; }); return m; });
  const N = 100000, best = new Array(k + 1).fill(0), a = [...Array(n).keys()];
  for (let t = 0; t < N; t++) {
    for (let i = 0; i < k; i++) { const j = i + Math.floor(Math.random() * (n - i)); const tmp = a[i]; a[i] = a[j]; a[j] = tmp; }
    let bb = 0; for (const m of real) { let h = 0; for (let i = 0; i < k; i++) h += m[a[i]]; if (h > bb) { bb = h; if (bb === k) break; } } best[bb]++;
  }
  return (chanceCache[key] = { N, prob: best.map(c => c / N) });
}
function chanceTable(g) {
  const k = GAMES[g].stages[0].draw, s = S.search[g];
  if (!s || !s.sims || !S.history[g].length) return '';
  const ref = chanceRef(g), rows = [];
  for (let h = Math.max(2, k - 3); h <= k; h++) {
    const p = ref.prob.slice(h).reduce((x, y) => x + y, 0), exp = s.sims * p, obs = s.best.slice(h).reduce((x, y) => x + (y || 0), 0);
    const pr = p > 0 ? p : 1 / ref.N / 10, sd = Math.sqrt(s.sims * pr * (1 - pr) + Math.pow(s.sims, 2) * pr * (1 - pr) / ref.N), z = (obs - s.sims * pr) / sd;
    rows.push(`<tr><td>${h} o más de ${k}</td><td class="n">${obs.toLocaleString('es-CO')}</td><td class="n">${exp < 10 ? dec(exp, 2) : Math.round(exp).toLocaleString('es-CO')}</td><td class="n">${p > 0 ? `1 cada ${Math.round(1 / p).toLocaleString('es-CO')}` : 'menos de 1 en 100.000'}</td><td>${exp >= 5 ? (Math.abs(obs - exp) <= Math.max(1, 3 * sd) ? '<span class="good">igual que el azar</span>' : z > 0 ? '<span class="warn">más que el azar</span>' : '<span class="warn">menos que el azar</span>') : '<span class="hint">aún pocas para comparar</span>'}</td></tr>`);
  }
  return `<div class="card"><h3>¿Las coincidencias superan al azar? · ${s.sims.toLocaleString('es-CO')} sorteos simulados contra ${S.history[g].length} reales</h3><table class="grid"><tr><th>Mejor coincidencia de cada simulación</th><th>Observadas</th><th>Esperadas por azar</th><th>Frecuencia esperada por simulación</th><th>Lectura</th></tr>${rows.join('')}</table><p class="hint">Lo esperado se mide comparando 100.000 combinaciones al azar con el mismo histórico. Si la simulación reprodujera de verdad lo que pasó en la máquina real, encontraría coincidencias más seguido que el azar; si van iguales, cada coincidencia es casualidad aunque se vea llamativa.</p></div>`;
}
function mcSummary(g, r) {
  const gm = GAMES[g], out = { sorteos: r.n, completos: r.complete, casos_guardados: r.saved };
  gm.stages.forEach((st, si) => {
    const real = ST.frequencies(stageDraws(g, si), st.balls.length);
    const hom = ST.homogeneity(real, r.freq[si]);
    out[st.id] = { simulado_vs_real: { chi2: +hom.chi.toFixed(2), gl: hom.df, p: +hom.p.toFixed(4) }, uniformidad_simulada_p: +ST.chi2p(chiUniform(r.freq[si], st.draw * r.complete), st.balls.length - 1).toFixed(4) };
  });
  const inf = r.influence, N0 = gm.stages[0].balls.length;
  const meanLoad = inf.loadHist.reduce((a, c, i) => a + c * i, 0) / Math.max(1, inf.loadHist.reduce((a, b) => a + b, 0));
  out.influencia_carga = { orden_medio_de_ingreso_de_las_extraidas: +meanLoad.toFixed(2), esperado_sin_influencia: (N0 - 1) / 2, chi2_p: +ST.chi2p(chiUniform(inf.loadHist, inf.loadHist.reduce((a, b) => a + b, 0)), N0 - 1).toFixed(4) };
  out.mejor_coincidencia_por_simulacion = r.hitDist;
  return out;
}
function chiUniform(arr, total) { const e = total / arr.length; let c = 0; for (const o of arr) c += (o - e) ** 2 / (e || 1); return c; }


/* ---------------- informe de tendencias (se regenera con cada sorteo nuevo) ---------------- */
let trendTimer = null, trendBusy = false;
function scheduleTrend() { clearTimeout(trendTimer); trendTimer = setTimeout(() => refreshTrend(), 1500); }
async function refreshTrend() {
  if (trendBusy || !S.history) return; trendBusy = true;
  try {
    const rep = await workerTask({ type: 'report', history: JSON.parse(JSON.stringify(S.history)) });
    if (rep && !rep.error) {
      S.trend = rep; window.api.store.set('trend', rep); await window.api.report.saveTrend(rep.md, rep.fecha);
      const ax = S.settings.excelAuto || {};
      if (ax.enabled && ax.folder) { try { await window.api.excel.export(S.history, rep, ax.folder, { correcciones: correccionesRows(), verificacion: verificacionRows() }); S.trend.excelAt = new Date().toISOString(); } catch (e) { S.trend.excelError = e.message; } }
      if (rep.alertas.length) toast(`Informe actualizado: ${rep.alertas.length} alerta(s). Revisa Análisis.`, 6000);
      if (currentView === 'analisis') renderAnalysis();
    }
  } finally { trendBusy = false; }
}
async function exportExcelNow(folder) {
  if (!S.trend) await refreshTrend();
  const r = await window.api.excel.export(S.history, S.trend, folder || null, { correcciones: correccionesRows(), verificacion: verificacionRows() });
  if (r) { toast(`Excel actualizados en ${esc(r.folder)}`); return r; }
  return null;
}
function prospectivaCard(g) {
  const gm = GAMES[g], st = gm.stages[0], L = S.prereg[g] || [], R = resumenPrereg(g);
  const prox = [...L].reverse().find(r => !r.resultado);
  const nm = (ks) => ks.map(k => ballHTML(g, 0, k, 1)).join('');
  let h = `<div class="card"><h2>Verificación prospectiva · predicciones registradas antes de cada sorteo</h2>
  <p class="hint">Antes de cada sorteo la app guarda lo que dice cada modelo, con fecha y huella SHA-256 (no se puede cambiar después). Cuando sale el sorteo, se califica. El <b>e-valor</b> es el capital de una apuesta justa contra el azar que empezó en 1: bajo puro azar casi nunca llega a ${UMBRAL_E} (probabilidad ≤ 1/${UMBRAL_E}, desigualdad de Ville), y se puede mirar después de cada sorteo sin hacer trampa.</p>`;
  if (R.evaluados) {
    h += `<div class="tablewrap"><table class="grid"><tr><th>Modelo</th><th>Sorteos calificados</th><th>Aciertos medios</th><th>Azar</th><th>e-valor</th><th>Lectura</th></tr>${R.resumen.map(x => `<tr><td>${esc(x.nombre)}</td><td class="n">${x.sorteos}</td><td class="n">${x.media == null ? '—' : dec(x.media, 3)}</td><td class="n">${dec(x.azar, 3)}</td><td class="n">${dec(x.e, x.e < 0.01 ? 4 : 2)}</td><td>${x.e >= UMBRAL_E ? '<span class="warn">evidencia contra el azar: vigilar si se sostiene</span>' : '<span class="good">sin evidencia: igual que el azar</span>'}</td></tr>`).join('')}</table></div>
    <p class="hint">${R.evaluados} predicciones calificadas · e-valor combinado ${dec(R.eCombinado, 3)} (promedio de los modelos; no necesita corrección por comparaciones múltiples).</p>`;
  } else h += `<p class="hint">Aún no hay sorteos calificados: la primera predicción registrada se califica cuando salga el próximo sorteo.</p>`;
  if (prox) h += `<p><b>Registrado para el sorteo ${prox.sorteo}</b> (${new Date(prox.creado).toLocaleString('es-CO')}): bayesiano ${nm(prox.modelos.bayes.top)} · calientes ${nm(prox.modelos.calientes.top)} · rezagadas ${nm(prox.modelos.rezagadas.top)}<br><span class="hint mono">huella ${esc((prox.huella || '').slice(0, 24))}…</span></p>`;
  return h + '</div>';
}
function trendCard() {
  const T = S.trend, ax = S.settings.excelAuto || {};
  if (!T) return `<div class="card"><h2>Informe de tendencias</h2><p class="hint">Se genera al cargar o descargar sorteos.</p><button id="trNow">Generarlo ahora</button></div>`;
  return `<div class="card"><h2>Informe de tendencias · ${T.fecha}</h2>
  <p>${T.alertas.length ? `<span class="warn"><b>${T.alertas.length} alerta(s):</b> ${esc(T.alertas.join(' · '))}</span>` : `<span class="good">Ninguna prueba se aparta del azar</span> después de corregir por pruebas múltiples, con ${T.total.toLocaleString('es-CO')} sorteos. No hay tendencia aprovechable.`}</p>
  <p class="hint">Se regenera solo cada vez que entran sorteos nuevos (descarga, Excel, texto o el agente) y queda guardado en la carpeta de informes.</p>
  <div class="row"><button id="trView">Ver informe completo</button><button id="trNow">Actualizar ahora</button><button class="primary" id="trXls">Exportar a Excel…</button></div>
  <div class="row"><label class="chk"><input type="checkbox" id="trAuto" ${ax.enabled ? 'checked' : ''}> Actualizar los Excel automáticamente en</label><span class="mono hint">${esc(ax.folder || 'ninguna carpeta elegida')}</span><button id="trFolder">Elegir carpeta</button></div>
  ${T.excelAt ? `<p class="hint">Excel actualizados por última vez: ${new Date(T.excelAt).toLocaleString('es-CO')}</p>` : ''}${T.excelError ? `<p class="bad">No se pudo escribir el Excel: ${esc(T.excelError)}</p>` : ''}
  <div class="md" id="trMd" hidden>${md(T.md)}</div></div>`;
}
function wireTrend() {
  if ($('trNow')) $('trNow').onclick = async () => { $('trNow').disabled = true; $('trNow').textContent = 'Calculando…'; await refreshTrend(); renderAnalysis(); };
  if ($('trView')) $('trView').onclick = () => { const el = $('trMd'); el.hidden = !el.hidden; $('trView').textContent = el.hidden ? 'Ver informe completo' : 'Ocultar informe'; };
  if ($('trXls')) $('trXls').onclick = () => exportExcelNow(null).then(() => renderAnalysis());
  if ($('trFolder')) $('trFolder').onclick = async () => { const r = await exportExcelNow(null); if (r) { S.settings.excelAuto = { enabled: true, folder: r.folder }; saveSettings(); renderAnalysis(); } };
  if ($('trAuto')) $('trAuto').onchange = (e) => { S.settings.excelAuto = Object.assign({}, S.settings.excelAuto, { enabled: e.target.checked }); saveSettings(); if (e.target.checked && !S.settings.excelAuto.folder) toast('Elige la carpeta donde se guardarán los Excel.'); };
}

/* ---------------- análisis ---------------- */
let anaStage = 0;
function renderAnalysis() {
  const g = S.game, gm = GAMES[g]; if (anaStage >= gm.stages.length) anaStage = 0;
  const st = gm.stages[anaStage], draws = stageDraws(g, anaStage), n = st.balls.length, k = st.draw;
  const A = ST.analyzeStage(draws, n, k);
  const hs = S.history[g].filter(d => d.stages[anaStage]), consec = hs.every((d, i) => i === 0 || !d.sorteo || !hs[i - 1].sorteo || d.sorteo - hs[i - 1].sorteo === 1);
  let h = `<div class="page-head"><h1>Análisis del histórico · ${gm.name}</h1><p class="lead">Cada prueba compara los sorteos reales con lo que daría una extracción perfectamente aleatoria. Un valor p bajo indica que el patrón sería raro por azar; con muchas pruebas a la vez, alguna saldrá baja por casualidad (1 de cada 20 con p < 0,05).</p></div>` + trendCard() + prospectivaCard(g);
  if (gm.stages.length > 1) h += `<div class="toolbar flat">${gm.stages.map((s, i) => `<button data-st="${i}" class="${i === anaStage ? 'primary' : ''}">${s.label}</button>`).join('')}</div>`;
  if (!draws.length) { $('analysisPage').innerHTML = h + `<div class="empty">No hay sorteos de ${gm.name} en el histórico. Agrégalos en Histórico.</div>` + mcBlock(g); wireAnalysis(); return; }
  h += `<div class="tiles">
    <div class="tile"><span>Sorteos</span><b>${A.D}</b><small>${A.D * k} balotas extraídas</small></div>
    <div class="tile"><span>Uniformidad por balota</span><b>p ${fmtP(A.p)}</b><small>χ² ${dec(A.chi, 1)} · ${A.df} gl · ${verdict(A.p)}</small></div>
    <div class="tile"><span>Repetición entre sorteos seguidos</span>${consec ? `<b>${dec(A.overlap.mean, 3)}</b><small>esperado ${dec(A.overlap.expected, 3)} · p ${fmtP(A.overlap.p)}</small>` : `<b>—</b><small>el histórico tiene huecos: no hay sorteos seguidos que comparar</small>`}</div>
    <div class="tile"><span>Esperado por balota</span><b>${dec(A.expected, 1)}</b><small>apariciones si todo fuera uniforme</small></div></div>`;
  h += `<div class="card"><h3>Frecuencia relativa por balota (1 = lo esperado) con intervalo del 95 %</h3>${freqChart(g, anaStage, A)}</div>`;
  if (g === 'colorloto') h += colorlotoBlock(draws);
  const gaps = A.gap.map((v, key) => ({ key, v })).sort((a, b) => b.v - a.v).slice(0, 10);
  h += `<div class="split"><div class="card"><h3>Más sorteos sin salir</h3><table class="grid"><tr><th>Balota</th><th>Sorteos sin salir</th><th>Prob. de un rezago así por azar</th></tr>${gaps.map(x => `<tr><td>${ballHTML(g, anaStage, x.key, 1)}</td><td class="n">${x.v}</td><td class="n">${pct(Math.pow(1 - k / n, x.v))}</td></tr>`).join('')}</table><p class="hint">Que una balota lleve muchos sorteos sin salir no aumenta su probabilidad de salir en el próximo.</p></div>
    <div class="card"><h3>Pares que más han salido juntos</h3><table class="grid"><tr><th>Par</th><th>Veces</th><th>Esperado</th></tr>${A.topPairs.map(x => `<tr><td>${ballHTML(g, anaStage, x.a, 1)} ${ballHTML(g, anaStage, x.b, 1)}</td><td class="n">${x.count}</td><td class="n">${dec(x.exp, 2)}</td></tr>`).join('')}</table><p class="hint">Hay ${n * (n - 1) / 2} pares posibles: el más frecuente siempre supera al esperado.</p></div></div>`;
  h += envBlock(g, anaStage);
  h += mcBlock(g);
  $('analysisPage').innerHTML = h; wireAnalysis();
}

function realEnvList(g) { return S.history[g].filter(d => d.env && d.env.tempC != null).map(d => Object.assign({ tempC: d.env.tempC }, d.env.presKPa ? { presKPa: d.env.presKPa } : {})); }
function envBlock(g, si) {
  const st = GAMES[g].stages[si], entries = S.history[g].filter(d => d.env && d.stages[si]).map(d => ({ stage: d.stages[si], env: d.env }));
  if (!entries.length) return '';
  const T = ST.envTests(entries, st.balls.length, st.draw, g === 'colorloto' && si === 0);
  let h = `<div class="card"><h2>¿Influye el ambiente del día?</h2><p class="hint">${T.sorteos_con_ambiente} sorteos tienen temperatura y presión registradas. Se comparan las frecuencias entre días fríos, templados y cálidos (y de presión baja, media y alta), y se mide si la suma de las balotas se correlaciona con cada variable.</p>`;
  if (T.nota) return h + `<p class="hint">${T.nota}</p></div>`;
  const row = (lab, x) => x ? `<tr><td>${lab}</td><td class="n">${dec(x.chi, 1)}</td><td class="n">${x.gl}</td><td class="n">${fmtP(x.p)}</td><td>${verdict(x.p)}</td></tr>` : '';
  h += `<div class="tablewrap"><table class="grid"><tr><th>Prueba</th><th>χ² / r</th><th>gl</th><th>p</th><th>Lectura</th></tr>`;
  for (const [k, lab] of [['temperatura', 'Temperatura'], ['presion', 'Presión']]) {
    const x = T[k]; if (!x) continue;
    h += row(`${lab}: frecuencia por balota en ${x.grupos.length} grupos (${x.grupos.join(' / ')} sorteos)`, x.balotas);
    if (x.colores) h += row(`${lab}: frecuencia por color`, x.colores);
    h += `<tr><td>${lab}: correlación con la suma del sorteo (rango ${dec(x.rango[0], 2)}–${dec(x.rango[1], 2)})</td><td class="n">r = ${dec(x.correlacion_suma.r, 3)}</td><td class="n">—</td><td class="n">${fmtP(x.correlacion_suma.p)}</td><td>${verdict(x.correlacion_suma.p)}</td></tr>`;
  }
  return h + `</table></div><p class="hint">Los sorteos se hacen en estudio cerrado: la temperatura nocturna de la ciudad varía poco (rango arriba) y no es la del interior de la máquina. Una ausencia de efecto es lo esperable.</p></div>`;
}
function freqChart(g, si, A) {
  const n = A.n, W = 900, H = 200, ml = 34, mb = 30, mt = 8, bw = (W - ml - 8) / n;
  const maxR = Math.max(2, ...A.balls.map(b => Math.min(3, b.hi)));
  const y = v => mt + (1 - Math.min(v, maxR) / maxR) * (H - mt - mb);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  for (const t of [0, 0.5, 1, 1.5, 2, 2.5, 3].filter(t => t <= maxR)) s += `<line x1="${ml}" x2="${W - 8}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 1 ? '#8c9ab0' : '#263347'}" stroke-dasharray="${t === 1 ? '4 3' : ''}"/><text x="${ml - 5}" y="${y(t) + 3}" text-anchor="end">${dec(t, 1)}</text>`;
  A.balls.forEach((b, i) => {
    const ball = GAMES[g].stages[si].balls[i], x = ml + i * bw;
    s += `<rect x="${x + bw * 0.18}" y="${y(b.ratio)}" width="${bw * 0.64}" height="${y(0) - y(b.ratio)}" fill="${ball.hex}" stroke="#0008"><title>${ball.name}: ${b.count} veces, ${dec(b.ratio, 2)}× lo esperado</title></rect>`;
    s += `<line x1="${x + bw / 2}" x2="${x + bw / 2}" y1="${y(b.hi)}" y2="${y(b.lo)}" stroke="#e4eaf3" stroke-width="1"/>`;
    if (n <= 43) s += `<text x="${x + bw / 2}" y="${H - 14}" text-anchor="middle">${ball.label}</text>`;
  });
  return s + '</svg>';
}
function colorlotoBlock(draws) {
  const W = ST.colorlotoWeights(draws), ref = ST.colorlotoReference(), cal = S.calib.colorloto || {};
  const sens = cal.sens;
  const mC = sens ? ST.massFromRatios(W.colors, sens) : null, mN = sens ? ST.massFromRatios(W.numbers, sens) : null;
  const row = (it, label, m) => `<tr><td>${label}</td><td class="n">${it.count}</td><td class="n">${dec(it.expected, 1)}</td><td class="n"><b>${dec(it.ratio, 3)}</b></td><td class="n">${dec(it.lo, 2)} – ${dec(it.hi, 2)}</td><td class="n ${Math.abs(it.z) > 1.96 ? 'warn' : ''}">${dec(it.z, 2)}</td>${m ? `<td class="n">${dec(m.raw, 2)} %</td><td class="n">${dec(m.shrunk, 2)} %</td>` : '<td class="n">—</td><td class="n">—</td>'}</tr>`;
  const head = `<tr><th></th><th>Apariciones</th><th>Esperado</th><th>Peso (obs/esp)</th><th>IC 95 %</th><th>z</th><th>Masa compatible</th><th>Masa ajustada</th></tr>`;
  let h = `<div class="card"><h2>ColorLoto: peso por color y por número</h2>
    <p class="hint">El <b>peso</b> es cuántas veces salió frente a lo esperado (1,000 = exactamente lo esperado). La <b>masa compatible</b> traduce ese peso a la diferencia de masa que, según la simulación, produciría el mismo efecto; la <b>masa ajustada</b> la reduce según su incertidumbre. Es una hipótesis física compatible con los datos, no una medición de las balotas reales.</p>
    <div class="split"><div><h3>Por color · χ² p ${fmtP(W.colorTest.p)} · ${verdict(W.colorTest.p)}</h3><div class="tablewrap"><table class="grid">${head}${W.colors.map((c, i) => row(c, `<span class="ball sm" style="background:${COLORLOTO_COLORS[i].hex};color:${COLORLOTO_COLORS[i].text}">●</span> ${COLORLOTO_COLORS[i].name}`, mC && mC[i])).join('')}</table></div></div>
    <div><h3>Por número · χ² p ${fmtP(W.numberTest.p)} · ${verdict(W.numberTest.p)}</h3><div class="tablewrap"><table class="grid">${head}${W.numbers.map((c, i) => row(c, `Número ${i + 1}`, mN && mN[i])).join('')}</table></div></div></div>
    <div class="row"><span class="hint">Sensibilidad medida: ${sens ? `<b>${dec(sens * 100, 3)} %</b> de cambio en la frecuencia por cada +1 % de masa (${cal.n} sorteos simulados por escenario, ${cal.at ? cal.at.slice(0, 10) : ''})` : 'sin medir'}.</span>
      <button id="measureSens">${sens ? 'Volver a medir' : 'Medir sensibilidad masa → frecuencia'}</button>
      ${sens ? '<button class="primary" id="applyMass">Aplicar masas ajustadas a la simulación</button>' : ''}<span class="hint" id="sensMsg"></span></div>
    <div class="prog" id="sensProg" hidden><i></i></div></div>`;
  // independencia y estructura
  const tab = W.table, max = Math.max(1, ...tab.flat()), exp = W.D * 6 / 42;
  h += `<div class="split"><div class="card"><h3>Color × número · independencia χ² p ${fmtP(W.independence.p)} · ${verdict(W.independence.p)}</h3><table class="grid heat"><tr><th></th>${[1, 2, 3, 4, 5, 6, 7].map(x => `<th>${x}</th>`).join('')}</tr>${tab.map((r, c) => `<tr><th>${COLORLOTO_COLORS[c].name}</th>${r.map(v => `<td style="background:rgba(67,196,214,${(v / max * 0.7).toFixed(2)})">${v}</td>`).join('')}</tr>`).join('')}</table><p class="hint">Esperado por casilla: ${dec(exp, 2)}.</p></div>
    <div class="card"><h3>Estructura de cada sorteo frente a azar puro</h3><table class="grid"><tr><th>Distintos</th>${[1, 2, 3, 4, 5, 6].map(i => `<th>${i}</th>`).join('')}</tr>
    <tr><td>Colores (obs / esp)</td>${[1, 2, 3, 4, 5, 6].map(i => `<td class="n">${W.distinctColors[i]} / ${dec(ref.colors[i] * W.D, 1)}</td>`).join('')}</tr>
    <tr><td>Números (obs / esp)</td>${[1, 2, 3, 4, 5, 6].map(i => `<td class="n">${W.distinctNumbers[i] || 0} / ${dec((ref.numbers[i] || 0) * W.D, 1)}</td>`).join('')}</tr></table>
    <p class="hint">Exceso de sorteos con colores o números repetidos sería señal de un sesgo mecánico (por ejemplo, balotas de un color que suben juntas).</p></div></div>`;
  return h;
}
function mcBlock(g) {
  const r = S.mc[g], gm = GAMES[g];
  let h = `<div class="card"><h2>Simulación frente a realidad</h2><p class="hint">Corre sorteos completos con la física y los parámetros actuales. Cada simulación se compara con todos los sorteos reales: las que aciertan ${(S.settings.minHits || {})[g] ?? DEFAULT_MIN_HITS[g]} o más balotas de algún sorteo pasado se guardan en <b>Casos guardados</b> con su orden de ingreso y posición inicial.</p>
    <div class="row"><label>Sorteos <input type="number" id="mcN" min="10" max="20000" step="10" value="${S.settings.mcN || 200}"></label><label class="chk"><input type="checkbox" id="mcEnv" ${S.history[g].some(d => d.env) ? 'checked' : 'disabled'}> Usar la temperatura y presión de los sorteos reales</label><button class="primary" id="mcRun">Ejecutar</button><button id="mcStop" disabled>Detener</button><span class="hint" id="mcMsg"></span></div><div class="prog"><i id="mcBar"></i></div>`;
  if (r && r.freq) {
    const sm = mcSummary(g, r);
    h += `<div class="tiles" style="margin-top:12px"><div class="tile"><span>Sorteos simulados</span><b>${r.complete}</b><small>${r.at ? r.at.slice(0, 16).replace('T', ' ') : ''}</small></div>
      ${gm.stages.map(st => `<div class="tile"><span>${st.label}: simulado vs real</span><b>p ${fmtP(sm[st.id].simulado_vs_real.p)}</b><small>${sm[st.id].simulado_vs_real.p < 0.05 ? '<span class="warn">las distribuciones difieren</span>' : 'sin diferencia detectable'}</small></div>`).join('')}
      <div class="tile"><span>Casos guardados en esta corrida</span><b>${r.saved}</b><small>coincidencias con sorteos reales</small></div></div>`;
    h += `<div class="split"><div><h3>¿Influye el orden de ingreso? (posición de carga de las balotas extraídas)</h3>${histChart(r.influence.loadHist, i => i + 1, 'orden de ingreso')}<p class="hint">Si la carga no influye, las barras son parejas. χ² p ${fmtP(sm.influencia_carga.chi2_p)} · orden medio ${dec(sm.influencia_carga.orden_medio_de_ingreso_de_las_extraidas, 1)} (sin influencia: ${dec(sm.influencia_carga.esperado_sin_influencia, 1)}).</p></div>
      <div><h3>Altura de reposo: extraídas frente a todas</h3>${pairHist(r.influence)}<p class="hint">Altura de cada balota justo antes de encender el aire, en cm desde el centro del globo.</p></div></div>`;
    h += `<h3 style="margin-top:12px">Mejor coincidencia de cada simulación con algún sorteo real</h3><div class="hint">${r.hitDist.map((c, i) => `${i} aciertos: ${c}`).join(' · ')}</div>`;
  }
  return h + '</div>';
}
function histChart(arr, lab, xl) {
  const W = 440, H = 150, ml = 30, mb = 24, mt = 6, n = arr.length, bw = (W - ml - 6) / n, max = Math.max(1, ...arr);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  const mean = arr.reduce((a, b) => a + b, 0) / n, ym = mt + (1 - mean / max) * (H - mt - mb);
  arr.forEach((v, i) => { const y = mt + (1 - v / max) * (H - mt - mb); s += `<rect x="${ml + i * bw + 1}" y="${y}" width="${Math.max(1, bw - 2)}" height="${H - mb - y}" fill="#43c4d6"><title>${lab(i)}: ${v}</title></rect>`; if (n <= 16 || i % 5 === 0) s += `<text x="${ml + i * bw + bw / 2}" y="${H - 10}" text-anchor="middle">${lab(i)}</text>`; });
  s += `<line x1="${ml}" x2="${W - 6}" y1="${ym}" y2="${ym}" stroke="#e8a046" stroke-dasharray="4 3"/><text x="${W - 6}" y="${ym - 3}" text-anchor="end" style="fill:#e8a046">uniforme</text><text x="${ml}" y="${H - 1}">${xl}</text>`;
  return s + '</svg>';
}
function pairHist(inf) {
  const a = inf.y0Drawn, b = inf.y0All, sa = a.reduce((x, y) => x + y, 0) || 1, sb = b.reduce((x, y) => x + y, 0) || 1;
  const W = 440, H = 150, ml = 30, mb = 24, mt = 6, n = a.length, bw = (W - ml - 6) / n;
  const max = Math.max(...a.map(v => v / sa), ...b.map(v => v / sb), 0.01);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}">`;
  for (let i = 0; i < n; i++) {
    const x = ml + i * bw, ya = mt + (1 - a[i] / sa / max) * (H - mt - mb), yb = mt + (1 - b[i] / sb / max) * (H - mt - mb);
    s += `<rect x="${x + 1}" y="${yb}" width="${bw / 2 - 1}" height="${H - mb - yb}" fill="#5e6b80"/><rect x="${x + bw / 2}" y="${ya}" width="${bw / 2 - 1}" height="${H - mb - ya}" fill="#43c4d6"/>`;
    if (i % 2 === 0) s += `<text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle">${Math.round((inf.binLo + i * inf.binW) * 100)}</text>`;
  }
  return s + `<rect x="${W - 150}" y="6" width="8" height="8" fill="#5e6b80"/><text x="${W - 138}" y="14">todas</text><rect x="${W - 90}" y="6" width="8" height="8" fill="#43c4d6"/><text x="${W - 78}" y="14">extraídas</text></svg>`;
}
function wireAnalysis() {
  wireTrend();
  document.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { anaStage = +b.dataset.st; renderAnalysis(); });
  if ($('mcRun')) $('mcRun').onclick = async () => {
    const g = S.game, n = Math.max(10, +$('mcN').value || 200); S.settings.mcN = n; saveSettings();
    $('mcRun').disabled = true; $('mcStop').disabled = false;
    const envList = $('mcEnv') && $('mcEnv').checked ? realEnvList(g) : null;
    const r = await runMC(g, n, S.params[g], { envList, onProg: (d, saved) => { $('mcBar').style.width = (d.i / d.n * 100) + '%'; $('mcMsg').textContent = `${d.i} de ${d.n} · ${saved} casos guardados · ~${Math.ceil(d.ms / d.i * (d.n - d.i) / 1000)} s restantes`; } });
    if (!r.error) { S.mc[g] = r; window.api.store.set('mc-' + g, r); }
    renderAnalysis();
  };
  if ($('mcStop')) $('mcStop').onclick = () => runMC.active && runMC.active.postMessage({ type: 'stop' });
  if ($('measureSens')) $('measureSens').onclick = () => measureSensitivity();
  if ($('applyMass')) $('applyMass').onclick = () => { const r = applyColorlotoMasses(); toast(`Masas aplicadas a ${r} balotas. Se usan desde el próximo sorteo.`); renderParams(); };
}
async function measureSensitivity(n = 150, pctMass = 5) {
  const g = 'colorloto', base = Object.assign({}, S.params[g], { massOffsets: {} });
  const prog = $('sensProg'); if (prog) prog.hidden = false;
  const set = (t) => { if ($('sensMsg')) $('sensMsg').textContent = t; };
  const seed0 = Math.floor(Math.random() * 1e9);
  // Escenarios: un color distinto en cada uno, con +pct de masa; mismas semillas que la línea base
  const r0 = await runMC(g, n, base, { tag: 'sens-base', seed0, onProg: d => { set(`Línea base ${d.i}/${n}`); prog && (prog.firstChild.style.width = d.i / n / 3 * 100 + '%'); } });
  const keysOf = (c) => Array.from({ length: 7 }, (_, i) => c * 7 + i);
  const scen = [0, 3];
  const ratios = [];
  for (let si = 0; si < scen.length; si++) {
    const c = scen[si];
    const r = await runMC(g, n, Object.assign({}, base, { biasKeys: keysOf(c), biasPct: pctMass }), { tag: 'sens', seed0, onProg: d => { set(`${COLORLOTO_COLORS[c].name} +${pctMass} %: ${d.i}/${n}`); prog && (prog.firstChild.style.width = (1 + si + d.i / n) / 3 * 100 + '%'); } });
    const f0 = keysOf(c).reduce((a, k) => a + r0.freq[0][k], 0), f1 = keysOf(c).reduce((a, k) => a + r.freq[0][k], 0);
    ratios.push((f1 / Math.max(1, f0) - 1) / pctMass);
  }
  const sens = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  S.calib[g] = { sens, n, pct: pctMass, at: new Date().toISOString(), detalle: ratios };
  window.api.store.set('calib-' + g, S.calib[g]);
  if (currentView === 'analisis') renderAnalysis();
  return S.calib[g];
}
function applyColorlotoMasses() {
  const W = ST.colorlotoWeights(stageDraws('colorloto', 0)), sens = (S.calib.colorloto || {}).sens; if (!sens) return 0;
  const mC = ST.massFromRatios(W.colors, sens), mN = ST.massFromRatios(W.numbers, sens), off = {};
  for (let c = 0; c < 6; c++) for (let n = 0; n < 7; n++) { const v = (mC[c].shrunk || 0) + (mN[n].shrunk || 0); if (Math.abs(v) > 1e-4) off[c * 7 + n] = Math.max(-20, Math.min(20, +v.toFixed(3))); }
  S.params.colorloto.massOffsets = off; saveParams('colorloto'); return Object.keys(off).length;
}



/* ---------------- calibración con videos ---------------- */
const DEFAULT_VIDEOS = [
  { t: 'Baloto y Revancha · canal EL RESULTADO (499 videos)', url: 'https://www.youtube.com/playlist?list=PLjqs1Y33qiYL4WMVhmAyILifefVuKOmR-', juegos: ['baloto', 'revancha'] },
  { t: 'ColorLoto · canal oficial Baloto (199 videos)', url: 'https://www.youtube.com/playlist?list=PLl7QSaU_M5s1ZBJ8tPzgi7EhZF6aI7jNc', juegos: ['colorloto'] },
];
const OBS_FIELDS = [
  ['alturaMax', 'Altura máxima que alcanzan las balotas', '% de la altura interior', 100],
  ['alturaMedia', 'Altura media de la nube de balotas', '% de la altura interior', 100],
  ['enAire', 'Balotas en el aire (no apoyadas en el fondo)', '%', 100],
  ['primera', 'Desde que se enciende el aire hasta la 1.ª extracción', 's', 1],
  ['entre', 'Tiempo medio entre extracciones', 's', 1],
];
let calibStage = 0, calibSim = null, calibFit = null;
const obsOf = (g, sid) => ((S.obs[g] || {})[sid]) || {};
function setObs(g, sid, patch) { S.obs[g] = S.obs[g] || {}; S.obs[g][sid] = Object.assign({}, S.obs[g][sid] || {}, patch); window.api.store.set('obs', S.obs); }
function workerTask(msg, onMsg) {
  return new Promise((resolve) => {
    const w = new Worker('mc-worker.js', { type: 'module' });
    w.onmessage = (e) => { if (e.data.type === msg.type) { w.terminate(); resolve(e.data.res); } else onMsg && onMsg(e.data); };
    w.onerror = (e) => { w.terminate(); resolve({ error: e.message }); };
    w.postMessage(msg);
  });
}
const GEMINI_VIDEO_PROMPT = (gname, stage) => `Eres un analista de video técnico. El video muestra un sorteo de ${gname} en Colombia con una máquina neumática de balotas. Analiza SOLO la máquina de "${stage.label}" (${stage.balls.length} balotas, cámara ${stage.machine && stage.machine.chamber === 'esfera' ? 'esférica' : 'cilíndrica'}).
Mide visualmente y responde solo con este JSON (números, o null si no se puede ver):
{"forma_camara":"cilindro|esfera|otra","altura_max_pct": % de la altura interior de la cámara que alcanzan las balotas más altas (percentil ~98),
"altura_media_pct": altura media de la nube de balotas en % de la altura interior,
"balotas_en_aire_pct": % de balotas que están en el aire y no apoyadas en el fondo durante la mezcla,
"segundos_hasta_primera_extraccion": desde que se enciende el aire hasta que la primera balota entra al tubo,
"segundos_entre_extracciones": promedio entre balotas consecutivas,
"tubo_succion": "descripción breve: desde dónde baja y su diámetro aproximado frente a la balota",
"carga_observada": "cómo se introducen las balotas",
"intervalo_analizado": "mm:ss–mm:ss", "confianza": "alta|media|baja", "notas": "observaciones físicas útiles para simular"}
No inventes valores: si algo no se ve con claridad, usa null y explícalo en notas.`;
async function geminiMeasure(g, si, url, meta) {
  const st = GAMES[g].stages[si];
  const txt = await window.api.ai.geminiVideo(S.settings.geminiModel || 'gemini-3.8-flash', url, GEMINI_VIDEO_PROMPT(GAMES[g].name, st), meta);
  const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('Gemini no devolvió JSON.');
  const j = JSON.parse(m[0]);
  const patch = { fuente: 'Gemini · ' + url, gemini: j };
  if (j.altura_max_pct != null) patch.alturaMax = j.altura_max_pct / 100;
  if (j.altura_media_pct != null) patch.alturaMedia = j.altura_media_pct / 100;
  if (j.balotas_en_aire_pct != null) patch.enAire = j.balotas_en_aire_pct / 100;
  if (j.segundos_hasta_primera_extraccion != null) patch.primera = j.segundos_hasta_primera_extraccion;
  if (j.segundos_entre_extracciones != null) patch.entre = j.segundos_entre_extracciones;
  setObs(g, st.id, patch);
  return j;
}
function renderCalib() {
  const g = S.game, gm = GAMES[g]; if (calibStage >= gm.stages.length) calibStage = 0;
  const st = gm.stages[calibStage], ob = obsOf(g, st.id), vids = DEFAULT_VIDEOS.filter(v => v.juegos.includes(g)).concat(S.settings.videos || []);
  let h = `<div class="page-head"><h1>Calibración con video · ${gm.name}</h1><p class="lead">Ajusta el soplador, la turbulencia y los tiempos para que la simulación se comporte como la máquina real: hasta dónde suben las balotas, cuántas están en el aire y cada cuánto sale una. Abre un video junto a la simulación 3D, anota lo que ves (o pide a Gemini que lo mida) y deja que la app busque los parámetros.</p></div>`;
  if (gm.stages.length > 1) h += `<div class="toolbar flat">${gm.stages.map((s2, i) => `<button data-cs="${i}" class="${i === calibStage ? 'primary' : ''}">Máquina: ${s2.label}</button>`).join('')}</div>`;
  h += `<div class="split"><div class="card"><h3>Videos de referencia</h3>${vids.map((v, i) => `<div class="row" style="justify-content:space-between"><span>${esc(v.t || v.url)}</span><button data-vid="${i}">Abrir junto a la simulación</button></div>`).join('') || '<p class="hint">Sin videos para este juego.</p>'}
    <div class="row"><input type="text" id="vUrl" placeholder="Enlace de un video de YouTube (watch?v=…)" style="flex:1"><button id="vOpen">Abrir</button><button id="vAdd">Guardar en la lista</button></div>
    <div class="row"><label class="chk"><input type="checkbox" id="vTop" checked> Ventana del video siempre visible</label></div>
    <p class="hint">Consejo: pon la vista 3D en «Frente», la velocidad en 1× y compara el mismo momento del sorteo (mezcla y extracción).</p></div>
    <div class="card"><h3>Medir el video con Gemini</h3><p class="hint">Gemini analiza un video público de YouTube y estima las métricas de la tabla. Pega el enlace de un video individual (no de la lista). ${S.settings.geminiKey ? '' : '<span class="warn">Configura la clave de Gemini en Configuración.</span>'}</p>
    <div class="row"><input type="text" id="gUrl" placeholder="https://www.youtube.com/watch?v=…" style="flex:1" value="${esc(ob.ultimoVideo || '')}"></div>
    <div class="row"><label>Desde <input type="text" id="gStart" placeholder="ej. 0:30" style="width:80px"></label><label>Hasta <input type="text" id="gEnd" placeholder="ej. 3:00" style="width:80px"></label><label>Cuadros/s <input type="number" id="gFps" min="0.2" max="10" step="0.5" value="2" style="width:70px"></label><button class="primary" id="gGo" ${S.settings.geminiKey ? '' : 'disabled'}>Medir con Gemini</button></div>
    <div class="hint" id="gMsg">${ob.gemini ? `Última medición (${esc(ob.gemini.confianza || 's/d')} confianza): ${esc(ob.gemini.notas || '')}` : ''}</div></div></div>`;
  const sm = calibSim && calibSim.g === g && calibSim.si === calibStage ? calibSim.m : null;
  const val = (k, v, sc) => (v == null ? '—' : sc === 100 ? dec(v * 100, 0) + ' %' : dec(v, 1) + ' s');
  h += `<div class="card"><h3>Lo observado frente a la simulación · ${st.label}</h3><div class="tablewrap"><table class="grid"><tr><th>Métrica</th><th>Video (editable)</th><th>Simulación actual</th><th>Diferencia</th></tr>${OBS_FIELDS.map(([k, lab, unit, sc]) => {
    const o = ob[k], sv = sm ? sm[k] : null;
    return `<tr><td>${lab}</td><td><input type="number" data-ob="${k}" step="${sc === 100 ? 1 : 0.5}" value="${o == null ? '' : +(o * sc).toFixed(1)}" style="width:90px"> <span class="hint">${unit}</span></td><td class="n">${val(k, sv, sc)}</td><td class="n">${o != null && sv != null ? (sc === 100 ? dec((sv - o) * 100, 0) + ' pts' : dec(sv - o, 1) + ' s') : '—'}</td></tr>`;
  }).join('')}</table></div>
  <div class="row"><button id="cMeasure">Medir la simulación</button><button class="primary" id="cFit">Ajustar parámetros a lo observado</button><span class="hint" id="cMsg">${ob.fuente ? 'Observación: ' + esc(ob.fuente) : ''}</span></div><div class="prog" id="cProg" hidden><i></i></div><div id="cFitOut"></div></div>`;
  if (calibFit && calibFit.g === g && calibFit.si === calibStage) h += fitHTML(calibFit.res);
  h += perfilHTML(g, calibStage);
  h += memoriaHTML(g, calibStage);
  $('calibPage').innerHTML = h;
  const objPf = objetivoPerfil(g, calibStage), soloColor = g === 'colorloto';
  if ($('pfMedir')) $('pfMedir').onclick = async () => {
    $('pfMedir').disabled = true; $('pfMsg').textContent = 'Simulando 2 sorteos y dibujándolos como los ve la cámara…';
    const res = await workerTask({ type: 'perfil', game: g, stage: calibStage, params: JSON.parse(JSON.stringify(S.params[g])), soloColor });
    perfilRes[`${g}:${calibStage}`] = { sim: res }; renderCalib();
  };
  if ($('pfAjustar')) $('pfAjustar').onclick = async () => {
    $('pfAjustar').disabled = true; $('pfProg').hidden = false;
    const res = await workerTask({ type: 'ajustePerfil', game: g, stage: calibStage, params: JSON.parse(JSON.stringify(S.params[g])), objetivo: objPf, soloColor, evaluaciones: 60 },
      (d) => { if (d.type === 'pfprog' && $('pfProg')) { $('pfProg').firstChild.style.width = (d.i / d.n * 100) + '%'; $('pfMsg').textContent = `Probando configuraciones: ${d.i} de ${d.n} · mejor distancia hasta ahora ${dec(d.d, 3)}`; } });
    perfilRes[`${g}:${calibStage}`] = Object.assign({}, perfilRes[`${g}:${calibStage}`] || {}, { ajuste: res, sim: res.validacion && res.validacion.perfil }); renderCalib();
  };
  if ($('pfRef')) $('pfRef').onclick = () => {
    const C = CALIBRACION_REFERENCIA_COLORLOTO;
    perfilRes[`${g}:${calibStage}`] = { sim: C.validacion.perfil, ajuste: Object.assign({ referencia: C.fecha }, C) }; renderCalib();
  };
  if ($('pfAplicar')) $('pfAplicar').onclick = () => {
    const A = (perfilRes[`${g}:${calibStage}`] || {}).ajuste; if (!A) return;
    const st2 = GAMES[g].stages[calibStage], P = S.params[g];
    Object.assign(P, A.cambios);
    if (A.geometria) { P.geom = P.geom || {}; P.geom[st2.id] = Object.assign({}, P.geom[st2.id] || {}, A.geometria); }
    saveParams(g); renderParams(); toast('Parámetros calibrados con el video aplicados a la simulación.'); renderCalib();
  };
  if ($('memGo')) $('memGo').onclick = async () => {
    $('memGo').disabled = true; $('memProg').hidden = false;
    const tiempos = [1, 2.5, 5, 10, 20], R = Math.max(10, Math.min(200, +$('memR').value || 30));
    const res = await workerTask({ type: 'memoria', game: g, stage: calibStage, params: JSON.parse(JSON.stringify(S.params[g])), tiempos, R }, (d) => { if (d.type === 'memprog' && $('memProg')) { $('memProg').firstChild.style.width = (d.i / d.n * 100) + '%'; $('memMsg').textContent = `${d.i} de ${d.n} sorteos simulados…`; } });
    memoriaRes[`${g}:${calibStage}`] = Object.assign({ at: new Date().toISOString() }, res); renderCalib();
  };
  document.querySelectorAll('[data-cs]').forEach(b => b.onclick = () => { calibStage = +b.dataset.cs; renderCalib(); });
  document.querySelectorAll('[data-vid]').forEach(b => b.onclick = () => window.api.video.open(vids[+b.dataset.vid].url, $('vTop').checked).catch(e => toast(esc(e.message))));
  $('vOpen').onclick = () => window.api.video.open($('vUrl').value.trim(), $('vTop').checked).catch(e => toast(esc(e.message)));
  $('vAdd').onclick = () => { const u = $('vUrl').value.trim(); if (!/youtu/.test(u)) return toast('Pega un enlace de YouTube.'); S.settings.videos = (S.settings.videos || []).concat([{ t: u, url: u, juegos: [g] }]); saveSettings(); renderCalib(); };
  document.querySelectorAll('[data-ob]').forEach(i => i.onchange = () => { const k = i.dataset.ob, sc = OBS_FIELDS.find(x => x[0] === k)[3]; setObs(g, st.id, { [k]: i.value === '' ? null : +i.value / sc, fuente: 'observación manual' }); renderCalib(); });
  $('gGo').onclick = async () => {
    const url = $('gUrl').value.trim(); if (!/youtu/.test(url)) return toast('Pega el enlace de un video de YouTube.');
    $('gGo').disabled = true; $('gMsg').textContent = 'Gemini está viendo el video (puede tardar un minuto)…';
    try { setObs(g, st.id, { ultimoVideo: url }); const j = await geminiMeasure(g, calibStage, url, { start: $('gStart').value.trim(), end: $('gEnd').value.trim(), fps: +$('gFps').value || undefined }); toast(`Gemini midió el video (confianza ${esc(j.confianza || 's/d')}). Revisa los valores antes de ajustar.`); }
    catch (e) { toast('Gemini: ' + esc(e.message), 7000); }
    renderCalib();
  };
  $('cMeasure').onclick = async () => {
    $('cMsg').textContent = 'Simulando 2 sorteos para medir…';
    const m = await workerTask({ type: 'behavior', game: g, stage: calibStage, params: JSON.parse(JSON.stringify(S.params[g])) });
    calibSim = { g, si: calibStage, m }; renderCalib();
  };
  $('cFit').onclick = async () => {
    const o = obsOf(g, st.id); if (o.alturaMax == null && o.alturaMedia == null && o.enAire == null) return toast('Anota al menos una altura o el % de balotas en el aire.');
    $('cFit').disabled = true; $('cProg').hidden = false;
    const res = await workerTask({ type: 'fit', game: g, stage: calibStage, params: JSON.parse(JSON.stringify(S.params[g])), obs: { alturaMax: o.alturaMax ?? null, alturaMedia: o.alturaMedia ?? null, enAire: o.enAire ?? null, primera: o.primera ?? null, entre: o.entre ?? null } },
      (d) => { if (d.type === 'fitprog') { $('cProg').firstChild.style.width = Math.min(100, d.evals / 34 * 100) + '%'; $('cMsg').textContent = `Probando soplador ${dec(d.pp.jetU, 1)} m/s, boca ${dec(d.pp.jetD * 100, 0)} cm, turbulencia ${dec(d.pp.ti * 100, 0)} % → altura máx ${dec(d.m.alturaMax * 100, 0)} %, en el aire ${dec(d.m.enAire * 100, 0)} %`; } });
    calibFit = { g, si: calibStage, res }; calibSim = { g, si: calibStage, m: res.simulado }; renderCalib();
  };
  if ($('cApply')) $('cApply').onclick = () => { Object.assign(S.params[g], calibFit.res.cambios); saveParams(g); renderParams(); toast('Parámetros aplicados. Se usan en el próximo sorteo.'); };
}
const perfilRes = {};
// Perfil medido cuadro a cuadro: por ahora, el del sorteo 218 de ColorLoto (máquina principal)
function objetivoPerfil(g, si) { return g === 'colorloto' && si === 0 ? PERFIL_VIDEO_COLORLOTO : null; }
function perfilSVG(obj, sim) {
  // barras horizontales por banda de altura: video (arriba de cada par) y simulación
  const n = 16, W = 520, H = 300, x0 = 92, bw = W - x0 - 20, bh = H / n;
  const mx = Math.max(0.05, ...obj.bandas.slice(0, n), ...(sim ? sim.bandas.slice(0, n) : [0]));
  let svg = `<svg viewBox="0 0 ${W} ${H + 34}" width="100%" style="max-width:${W}px" role="img" aria-label="Perfil de alturas: video frente a simulación">`;
  for (let i = 0; i < n; i++) {
    const y = H - (i + 1) * bh, h0 = BANDAS.desde + i * BANDAS.paso;
    if (i % 2 === 0) svg += `<text x="${x0 - 8}" y="${y + bh * 0.75}" text-anchor="end" font-size="11" fill="currentColor" opacity="0.7">${Math.round((h0 + BANDAS.paso) * 100)} %</text>`;
    svg += `<rect x="${x0}" y="${y + 1}" width="${Math.max(0, obj.bandas[i] / mx * bw)}" height="${bh / 2 - 1}" fill="#E8A046"/>`;
    if (sim) svg += `<rect x="${x0}" y="${y + bh / 2}" width="${Math.max(0, sim.bandas[i] / mx * bw)}" height="${bh / 2 - 1}" fill="#4F8FE8"/>`;
  }
  svg += `<line x1="${x0}" y1="0" x2="${x0}" y2="${H}" stroke="currentColor" opacity="0.3"/>`;
  svg += `<rect x="${x0}" y="${H + 12}" width="12" height="10" fill="#E8A046"/><text x="${x0 + 18}" y="${H + 21}" font-size="12" fill="currentColor">video cuadro a cuadro</text>`;
  if (sim) svg += `<rect x="${x0 + 190}" y="${H + 12}" width="12" height="10" fill="#4F8FE8"/><text x="${x0 + 208}" y="${H + 21}" font-size="12" fill="currentColor">simulación vista por la cámara</text>`;
  return svg + '</svg>';
}
function perfilHTML(g, si) {
  const obj = objetivoPerfil(g, si), st = GAMES[g].stages[si];
  if (!obj) return `<div class="card"><h3>Perfil de alturas cuadro a cuadro · ${st.label}</h3><p class="hint">Por ahora hay medición cuadro a cuadro solo de la máquina principal de ColorLoto (sorteo 218). Para esta máquina usa la tabla de arriba con lo que veas en un video.</p></div>`;
  const R = perfilRes[`${g}:${si}`] || {}, sim = R.sim, A = R.ajuste;
  const fila = (lab, a, b, f = (v) => pct(v, 0)) => `<tr><td>${lab}</td><td class="n">${a == null ? '—' : f(a)}</td><td class="n">${b == null ? '—' : f(b)}</td></tr>`;
  let h = `<div class="card"><h3>Perfil de alturas: video cuadro a cuadro frente a la simulación · ${st.label}</h3>
  <p class="hint">${esc(obj.fuente)}. Se midieron los píxeles visibles de las balotas de color en cada cuadro durante la mezcla. La simulación se dibuja igual: de frente, con la cámara 12° más alta y las balotas de adelante tapando a las de atrás.</p>
  <div class="split"><div>${perfilSVG(obj, sim)}</div><div><table class="grid"><tr><th>Medida (fracción de la altura interior)</th><th>Video</th><th>Simulación</th></tr>
  ${fila('Altura media', obj.media, sim && sim.media)}${fila('Mitad de las balotas por debajo de', obj.p50, sim && sim.p50)}${fila('90 % por debajo de', obj.p90, sim && sim.p90)}${fila('98 % por debajo de', obj.p98, sim && sim.p98)}
  ${fila('Primera extracción tras encender el aire', obj.primera, sim && sim.primera, v => dec(v, 1) + ' s')}</table>
  <p class="hint">Geometría medida: cámara de ${dec(obj.geometria.diametroEnBalotas, 2)} balotas de diámetro y ${obj.geometria.alturaEnBalotas} de alto; el tubo baja hasta el ${Math.round(obj.geometria.bocaTubo * 100)} % de la altura.</p></div></div>
  <div class="row"><button id="pfMedir">Medir el perfil simulado</button><button id="pfRef" title="Resultado ya calculado el 13-dic-2026 contra este mismo video">Ver la calibración de referencia</button><button class="primary" id="pfAjustar">Ajustar al video (≈ 3–5 min)</button><span class="hint" id="pfMsg">${sim ? `Distancia al video: ${dec(R.ajuste ? R.ajuste.validacion.d : distanciaPerfil(sim, obj), 3)} (0 sería idéntico)` : ''}</span></div><div class="prog" id="pfProg" hidden><i></i></div>`;
  if (A) {
    const lab = { voidage: ['Arrastre en suspensión densa', '', 1], tubeR: ['Radio del tubo', 'cm', 100], jetU: ['Velocidad del soplador', 'm/s', 1], jetD: ['Boca del soplador', 'cm', 100], U: ['Recirculación', 'm/s', 1], ti: ['Turbulencia', '%', 100], swirl: ['Giro del aire', 'rad/s', 1], tMix: ['Mezcla antes de abrir', 's', 1], tGap: ['Pausa entre balotas', 's', 1] };
    const geoLab = { Rc: ['Radio de la cámara', 'cm', 100], Hc: ['Altura de la cámara', 'cm', 100], tubeDepth: ['Profundidad del tubo', '%', 100] };
    h += `<h3 style="margin-top:12px">${A.referencia ? `Calibración de referencia (${esc(A.referencia)})` : `Parámetros calibrados con el video (${A.evaluaciones} simulaciones)`}</h3><table class="grid"><tr><th>Parámetro</th><th>Actual</th><th>Calibrado</th></tr>${Object.entries(A.cambios).map(([k, v]) => lab[k] ? `<tr><td>${lab[k][0]}</td><td class="n">${dec((S.params[g][k] ?? 0) * lab[k][2], 2)} ${lab[k][1]}</td><td class="n"><b>${dec(v * lab[k][2], 2)} ${lab[k][1]}</b></td></tr>` : '').join('')}${Object.entries(A.geometria || {}).map(([k, v]) => `<tr><td>${geoLab[k][0]}</td><td class="n">${(((S.params[g].geom || {})[st.id] || {})[k]) == null ? '—' : dec(S.params[g].geom[st.id][k] * geoLab[k][2], 1) + ' ' + geoLab[k][1]}</td><td class="n"><b>${dec(v * geoLab[k][2], 1)} ${geoLab[k][1]}</b></td></tr>`).join('')}</table>
    <p class="hint">${A.referencia ? `Distancia al video: ${dec(A.validacion.d, 2)} con ${A.validacion.semillas} semillas nuevas (0 sería idéntico). Sin la suspensión densa, el mejor ajuste quedó en ${dec(A.comparacion.sinSuspension, 2)}; con los parámetros anteriores, en ${dec(A.comparacion.antes, 2)}. Los tiempos de extracción se ajustaron aparte: primera a ${dec(A.validacion.perfil.primera, 1)} s y luego cada ${dec(A.validacion.entre, 1)} s.` : `Distancia al video: ${dec(A.ajuste.d, 3)} en el ajuste y ${dec(A.validacion.d, 3)} con semillas nuevas (0 sería idéntico).`} Calibrar la física no vuelve predecible el sorteo: solo hace que la simulación se parezca a la máquina real.</p>
    <div class="row"><button class="primary" id="pfAplicar">Aplicar a la simulación</button></div>`;
  }
  return h + '</div>';
}
const memoriaRes = {};
function memoriaHTML(g, si) {
  const st = GAMES[g].stages[si], r = memoriaRes[`${g}:${si}`], N = st.balls.length;
  let h = `<div class="card"><h3>¿La máquina olvida el orden en que entraron las balotas? · ${st.label}</h3>
  <p class="hint">Se simulan sorteos con distintos tiempos de mezcla y se mira en qué puesto entró cada balota extraída (1 = primera en entrar, ${N} = última). Si la mezcla es completa, el puesto medio es ${dec((N + 1) / 2, 1)} y la primera extraída puede ser cualquiera. Si las últimas en entrar (arriba de la pila) salen antes, la máquina "recuerda" la carga: entonces el orden de carga real importaría y valdría la pena observarlo en los videos.</p>
  <div class="row"><label>Sorteos por tiempo de mezcla <input type="number" id="memR" min="10" max="200" value="30" style="width:70px"></label><button class="primary" id="memGo">Medir la memoria</button><span class="hint" id="memMsg">Tarda unos minutos (5 tiempos de mezcla).</span></div><div class="prog" id="memProg" hidden><i></i></div>`;
  if (r && r.filas) {
    h += `<div class="tablewrap"><table class="grid"><tr><th>Mezcla antes de abrir</th><th>Sorteos</th><th>Puesto medio de las extraídas</th><th>Puesto medio de la primera</th><th>Extraídas que entraron en el último 25 %</th><th>Lectura</th></tr>${r.filas.map(f => `<tr><td class="n">${dec(f.tMix, 1)} s</td><td class="n">${f.sorteos}</td><td class="n">${dec(f.puestoMedio + 1, 1)} <span class="hint">(z ${dec(f.zTodas, 1)})</span></td><td class="n">${dec(f.puestoPrimera + 1, 1)} <span class="hint">(z ${dec(f.zPrimera, 1)})</span></td><td class="n">${pct(f.fraccUltimas, 0)} <span class="hint">(azar 25 %)</span></td><td>${Math.abs(f.zTodas) < 2 && Math.abs(f.zPrimera) < 2 ? '<span class="good">sin memoria detectable</span>' : '<span class="warn">recuerda la carga</span>'}</td></tr>`).join('')}</table></div>
    ${r.conjunto ? `<p><b>Todos los tiempos juntos</b> (${r.conjunto.primeras} sorteos): la primera extraída entró en promedio en el puesto ${dec(r.conjunto.puestoPrimera + 1, 1)} (z ${dec(r.conjunto.zPrimera, 1)}) y las extraídas en el ${dec(r.conjunto.puestoMedio + 1, 1)} (z ${dec(r.conjunto.zTodas, 1)}). ${Math.abs(r.conjunto.zPrimera) >= 2 || Math.abs(r.conjunto.zTodas) >= 2 ? '<span class="warn">La máquina simulada recuerda la carga: las últimas en entrar salen antes.</span>' : '<span class="good">No se detecta memoria.</span>'}</p>` : ''}
    <p class="hint">${!r.algunaSignificativa ? `Con ${r.R} sorteos por tiempo de mezcla solo se detectan efectos grandes; usa 30 o más para una conclusión por tiempo.` : r.olvidaDesde != null ? `Por tiempo de mezcla, la memoria deja de distinguirse desde unos ${dec(r.olvidaDesde, 1)} s.` : 'La memoria se sigue viendo en los tiempos largos: la mezcla simulada no es completa.'} Esperado sin memoria: ${dec((N + 1) / 2, 1)}. |z| mayor que 2 indica memoria.</p>`;
  }
  return h + '</div>';
}
function fitHTML(r) {
  if (!r || r.error) return `<div class="empty">No se pudo ajustar${r && r.error ? ': ' + esc(r.error) : ''}.</div>`;
  const lab = { jetU: ['Velocidad del soplador', 'm/s', 1], jetD: ['Boca del soplador', 'cm', 100], ti: ['Turbulencia', '%', 100], U: ['Recirculación', 'm/s', 1], tMix: ['Mezcla antes de abrir', 's', 1], tGap: ['Pausa entre balotas', 's', 1] };
  return `<div class="card"><h3>Parámetros propuestos (${r.evaluaciones} simulaciones, error ${dec(r.error, 4)})</h3><table class="grid"><tr><th>Parámetro</th><th>Actual</th><th>Propuesto</th></tr>${Object.entries(r.cambios).map(([k, v]) => `<tr><td>${lab[k][0]}</td><td class="n">${dec(S.params[S.game][k] * lab[k][2], 1)} ${lab[k][1]}</td><td class="n"><b>${dec(v * lab[k][2], 1)} ${lab[k][1]}</b></td></tr>`).join('')}</table>
  <p class="hint">${r.error > 0.02 ? 'Queda una diferencia apreciable: el modelo de aire no reproduce exactamente lo observado. Revisa las medidas de la cámara o la observación.' : 'La simulación reproduce bien lo observado.'}</p><div class="row"><button class="primary" id="cApply">Aplicar a la simulación</button></div></div>`;
}

/* ---------------- modelos probabilísticos ---------------- */
let predRes = {};
function predictInputs(g, alpha) {
  const gm = GAMES[g], p = S.params[g], sens = g === 'colorloto' ? (S.calib.colorloto || {}).sens || 0 : 0, mc = S.mc[g];
  return gm.stages.map((st, si) => ({ draws: stageDraws(g, si), n: st.balls.length, k: st.draw, simFreq: mc && mc.freq ? mc.freq[si] : null, alpha, massOffsets: si === 0 ? p.massOffsets : null, keys: st.balls.map(b => b.key), sens }));
}
function computePredictions(g, alpha = 50) {
  return new Promise((resolve) => {
    const w = new Worker('mc-worker.js', { type: 'module' });
    w.onmessage = (e) => { if (e.data.type === 'predict') { w.terminate(); predRes[g] = { at: new Date().toISOString(), alpha, stages: e.data.res }; resolve(predRes[g]); } };
    w.onerror = (e) => { w.terminate(); resolve({ error: e.message }); };
    w.postMessage({ type: 'predict', stages: predictInputs(g, alpha) });
  });
}
function scoreTxt(sc) { if (!sc) return '<small>hacen falta más de 25 sorteos para evaluarlo</small>'; const z = sc.se ? sc.bits / sc.se : 0; return `<small>${sc.bits >= 0 ? '+' : ''}${dec(sc.bits, 4)} bits/sorteo ± ${dec(sc.se, 4)} frente al azar · ${sc.tests} sorteos · ${Math.abs(z) < 2 ? '<span class="good">sin ventaja demostrable</span>' : z > 0 ? '<span class="warn">mejor que el azar (verificar)</span>' : '<span class="bad">peor que el azar</span>'}</small>`; }
function renderPrediction() {
  const g = S.game, gm = GAMES[g], R = predRes[g];
  let h = `<div class="page-head"><h1>Modelos probabilísticos · ${gm.name}</h1><p class="lead">Tres modelos estiman la probabilidad de que cada balota salga en el próximo sorteo. El <b>previo</b> no necesita simular: combina el histórico con un prior uniforme y, si hay masas por balota, con su efecto físico. El de <b>simulación</b> usa lo que produjo la física 3D. El <b>conjunto</b> usa la simulación como prior bayesiano (conjugado de Dirichlet) y lo actualiza con los sorteos reales; su peso τ se elige por desempeño fuera de muestra.</p></div>
  <div class="note">Cada modelo se califica prediciendo sorteos pasados que no vio (walk-forward). La unidad es bits por sorteo frente al azar: 0 significa que no predice mejor que elegir al azar. Si un modelo no supera 0 de forma clara, sus probabilidades no deben usarse para apostar.</div>
  <div class="toolbar flat"><label>Fuerza del prior α (sorteos equivalentes) <input type="number" id="prAlpha" min="0" max="5000" value="${R ? R.alpha : 50}"></label><button class="primary" id="prRun">Calcular modelos</button><span class="hint" id="prMsg">${S.mc[g] && S.mc[g].freq ? `Simulación disponible: ${S.mc[g].complete} sorteos.` : 'Sin simulación: corre Monte Carlo en Análisis para habilitar los modelos de simulación y conjunto.'}</span></div>`;
  if (R && !R.error) R.stages.forEach((M, si) => {
    const st = gm.stages[si], n = st.balls.length, k = st.draw, base = k / n, models = Object.entries(M);
    h += `<h2 style="margin-top:8px">${st.label}</h2><div class="tiles">${models.map(([id, m]) => `<div class="tile"><span>${esc(m.name)}</span><b>${m.score ? (m.score.bits >= 0 ? '+' : '') + dec(m.score.bits, 4) + ' bits' : '—'}</b>${scoreTxt(m.score)}</div>`).join('')}</div>`;
    h += `<div class="split"><div class="card"><h3>Probabilidad de salir en el próximo sorteo (azar: ${pct(base, 2)})</h3><div class="tablewrap" style="max-height:420px"><table class="grid"><tr><th>Balota</th>${models.map(([, m]) => `<th>${esc(m.name.split(' · ')[0])}</th>`).join('')}</tr>${[...Array(n).keys()].sort((a, b) => (models[models.length - 1][1].pi[b] - models[models.length - 1][1].pi[a])).map(i => `<tr><td>${ballHTML(g, si, i, 1)}</td>${models.map(([, m]) => { const r = m.pi[i] / base; return `<td class="n ${r > 1.05 ? 'warn' : ''}">${pct(m.pi[i], 2)} <span class="hint">${dec(r, 3)}×</span></td>`; }).join('')}</tr>`).join('')}</table></div></div>
      <div class="card"><h3>Combinación más probable según cada modelo</h3>${models.map(([, m]) => `<div style="margin-bottom:12px"><div class="hint">${esc(m.name)}</div>${drawHTML(g, [m.top], false)}<div class="hint">Probabilidad ${m.topComboProb.toExponential(3).replace('.', ',')} · ${dec(m.vsUniform, 3)}× la de cualquier combinación al azar (1 en ${comb(n, k).toLocaleString('es-CO')})</div></div>`).join('')}</div></div>`;
  });
  else if (R && R.error) h += `<div class="empty">Error: ${esc(R.error)}</div>`;
  else h += `<div class="empty">Pulsa Calcular modelos. Con un histórico de cientos de sorteos el cálculo tarda unos segundos.</div>`;
  $('predPage').innerHTML = h;
  $('prRun').onclick = async () => { $('prRun').disabled = true; $('prMsg').textContent = 'Calculando y evaluando fuera de muestra…'; await computePredictions(g, Math.max(0, +$('prAlpha').value || 0)); renderPrediction(); };
}

/* ---------------- casos guardados ---------------- */
let caseMin = null;

function bgPanel(g) {
  const B = S.settings.bg;
  return `<div class="card"><h2>Búsqueda continua de coincidencias</h2><p class="hint">Simula sorteos en segundo plano, en lotes, rotando entre los juegos elegidos, con el ambiente de días reales. Cada simulación se compara con todo el histórico; las que coinciden se guardan con sus parámetros y te avisan. Cada sorteo simulado tarda alrededor de un segundo.</p>
  <div class="row">${GAME_IDS.map(x => `<label class="chk"><input type="checkbox" data-bgg="${x}" ${B.games.includes(x) ? 'checked' : ''}> ${GAMES[x].name}</label>`).join('')}<label>Lote <input type="number" id="bgBatch" min="10" max="1000" value="${B.batch}"></label><button class="${bg.on ? '' : 'primary'}" id="bgGo">${bg.on ? 'Detener búsqueda' : 'Iniciar búsqueda'}</button></div>
  <div class="row"><span class="hint" id="bgMsg">${bg.on ? esc(bg.msg || 'Iniciando…') : 'Detenida.'}</span></div>
  <div class="row"><label>Avisar desde <input type="number" id="ntFrom" min="1" max="${GAMES[g].stages[0].draw}" value="${notifyFrom(g)}"> aciertos en ${GAMES[g].name}</label><label class="chk"><input type="checkbox" id="ntDesk" ${S.settings.desktopNotify !== false ? 'checked' : ''}> Notificación de Windows</label><span class="hint">Los avisos se agrupan: como máximo uno cada 45 s.</span></div></div>`;
}
function notifPanel() {
  const L = (S.notifs || []).slice(0, 30);
  return `<div class="card"><h3>Avisos recientes (todos los juegos)</h3>${L.length ? `<div class="tablewrap" style="max-height:260px"><table class="grid"><tr><th>Cuándo</th><th>Juego</th><th>Aciertos</th><th>Sorteo real</th><th>Semilla</th><th>Parámetros</th><th></th></tr>${L.map(n => `<tr><td class="mono">${n.at.slice(0, 16).replace('T', ' ')}</td><td>${esc(n.juego)}</td><td class="n"><b>${n.aciertos}/${n.de}</b>${n.super ? ' + SB' : ''}</td><td>${n.sorteo || '—'} · ${n.fecha || ''}</td><td class="n">${n.seed}</td><td class="hint">${esc(n.params)}</td><td><button data-nplay="${n.id}" data-ng="${n.g}">Reproducir</button></td></tr>`).join('')}</table></div>` : '<p class="hint">Sin avisos todavía.</p>'}</div>`;
}
function wireBg() {
  document.querySelectorAll('[data-bgg]').forEach(i => i.onchange = () => { const s2 = new Set(S.settings.bg.games); i.checked ? s2.add(i.dataset.bgg) : s2.delete(i.dataset.bgg); S.settings.bg.games = [...s2]; saveSettings(); });
  $('bgBatch').onchange = (e) => { S.settings.bg.batch = Math.max(10, +e.target.value || 40); saveSettings(); };
  $('bgGo').onclick = () => { if (bg.on) { bg.on = false; if (runMC.active) runMC.active.postMessage({ type: 'stop' }); bg.msg = 'Deteniendo…'; } else { bg.on = true; bgLoop(); } renderCases(); };
  $('ntFrom').onchange = (e) => { S.settings.notifyFrom = Object.assign({}, S.settings.notifyFrom, { [S.game]: Math.max(1, +e.target.value || 1) }); saveSettings(); };
  $('ntDesk').onchange = (e) => { S.settings.desktopNotify = e.target.checked; saveSettings(); };
  document.querySelectorAll('[data-nplay]').forEach(b => b.onclick = () => {
    const g2 = b.dataset.ng, c = S.cases[g2].find(x => x.id === b.dataset.nplay); if (!c) return toast('Ese caso ya no está guardado.');
    if (S.game !== g2) { S.game = g2; renderGames(); renderParams(); }
    replay = c; renderResults.prev = []; showView('sorteo'); startDraw(c.seed); toast('Reproduciendo el caso con su semilla y parámetros originales.');
  });
}
function renderCases() {
  const g = S.game, gm = GAMES[g], L = S.cases[g], k0 = gm.stages[0].draw, N0 = gm.stages[0].balls.length;
  if (caseMin === null) caseMin = 0;
  const list = L.filter(c => c.best >= caseMin);
  const byHits = {}; for (const c of L) byHits[c.best] = (byHits[c.best] || 0) + 1;
  const loads = L.flatMap(c => c.carga || []), mLoad = loads.length ? loads.reduce((a, b) => a + b, 0) / loads.length : null;
  const ys = L.flatMap(c => c.y0 || []), mY = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null;
  let h = `<div class="page-head"><h1>Casos guardados · ${gm.name}</h1><p class="lead">Simulaciones cuyo resultado coincidió con un sorteo real pasado. Cada caso conserva la semilla, todos los parámetros, el orden de ingreso de las balotas y su posición de reposo, así que se puede reproducir exactamente en 3D y estudiar qué condiciones iniciales lo produjeron.</p></div>
  <div class="tiles"><div class="tile"><span>Casos</span><b>${L.length}</b><small>${Object.entries(byHits).sort((a, b) => b[0] - a[0]).map(([h, c]) => `${h} aciertos: ${c}`).join(' · ') || 'ninguno todavía'}</small></div>
  <div class="tile"><span>Orden medio de ingreso de las extraídas</span><b>${mLoad === null ? '—' : dec(mLoad + 1, 1)}</b><small>sin influencia: ${dec((N0 + 1) / 2, 1)}</small></div>
  <div class="tile"><span>Altura media de reposo</span><b>${mY === null ? '—' : dec(mY * 100, 1) + ' cm'}</b><small>desde el centro del globo</small></div>
  <div class="tile"><span>Umbral de guardado</span><b>${(S.settings.minHits || {})[g] ?? DEFAULT_MIN_HITS[g]} de ${k0}</b><small>se cambia en Configuración</small></div></div>
  ${bgPanel(g)}${chanceTable(g)}${notifPanel()}
  <div class="toolbar flat"><label>Mostrar con al menos <select id="caseMin">${[0, 1, 2, 3, 4, 5, 6].filter(x => x <= k0).map(x => `<option value="${x}" ${x === caseMin ? 'selected' : ''}>${x} aciertos</option>`).join('')}</select></label><button id="caseExport">Exportar casos (JSON)</button><button id="caseClear">Vaciar casos</button></div>`;
  if (!list.length) h += `<div class="empty">No hay casos. Ejecuta una simulación Monte Carlo en Análisis: los sorteos simulados que coincidan con la realidad se guardan aquí automáticamente.</div>`;
  else h += `<div class="tablewrap"><table class="grid"><tr><th>Creado</th><th>Semilla</th><th>Resultado simulado</th><th>Coincide con</th><th>Aciertos</th><th>Parámetros</th><th>Orden de ingreso de las extraídas</th><th></th></tr>${list.slice(0, 400).map(c => {
    const m = c.matches[0] || {}; const real = S.history[g].find(d => d.id === m.drawId);
    return `<tr><td class="mono">${c.creado.slice(0, 16).replace('T', ' ')}</td><td class="n">${c.seed}</td><td>${drawHTML(g, c.stages)}</td><td>${real ? drawHTML(g, real.stages) : ''}<div class="hint">sorteo ${m.sorteo || '—'} · ${m.fecha || ''}${c.matches.length > 1 ? ` · y ${c.matches.length - 1} más` : ''}</div></td><td class="n"><b>${c.best}</b>${m.super ? ' + SB' : ''}<div class="hint">${esc(c.tag || '')}</div></td><td class="hint" style="max-width:260px">${esc(paramLine(c.params, c.ambiente, g))}</td><td class="mono">${(c.carga || []).map(x => x + 1).join(', ')}</td><td><button data-play="${c.id}">Reproducir en 3D</button></td></tr>`;
  }).join('')}</table></div>`;
  $('casesPage').innerHTML = h;
  $('caseMin').onchange = (e) => { caseMin = +e.target.value; renderCases(); };
  $('caseExport').onclick = async () => { const p = await window.api.file.save(`casos-${g}.json`, JSON.stringify(S.cases[g], null, 1)); if (p) toast('Exportado a ' + esc(p)); };
  $('caseClear').onclick = (e) => { if (!e.target.dataset.c) { e.target.dataset.c = 1; e.target.textContent = '¿Vaciar todos?'; e.target.classList.add('danger'); return; } S.cases[g] = []; saveCases(g); renderCases(); };
  wireBg();
  document.querySelectorAll('[data-play]').forEach(b => b.onclick = () => {
    const c = S.cases[g].find(x => x.id === b.dataset.play); if (!c) return;
    replay = c; renderResults.prev = []; showView('sorteo'); startDraw(c.seed); toast('Reproduciendo el caso con su semilla y parámetros originales.');
  });
}

/* ---------------- backtesting ---------------- */
function renderBacktest() {
  const g = S.game, gm = GAMES[g];
  let h = `<div class="page-head"><h1>Backtesting · ${gm.name}</h1><p class="lead">Prueba estrategias de selección contra el pasado sin hacer trampa: para cada sorteo, la estrategia solo ve los sorteos anteriores. Si una estrategia acierta en promedio más que el azar de forma significativa, habría una señal; en loterías bien operadas lo esperable es que ninguna la tenga.</p></div>
  <div class="toolbar flat"><label>Ventana de sorteos previos <input type="number" id="btWin" min="5" max="2000" value="${S.settings.btWin || 50}"></label><button class="primary" id="btRun">Ejecutar</button></div><div id="btOut"></div>
  <div class="card"><h2>Generar una combinación</h2><p class="hint">Cualquier combinación tiene la misma probabilidad: 1 en ${jackpotOdds(gm).toLocaleString('es-CO')}. Elegir números poco populares no cambia esa probabilidad, pero reduce la chance de compartir el premio.</p>
  <div class="row"><select id="genMode"><option value="aleatoria">Aleatoria</option><option value="historico">Ponderada por el histórico</option><option value="simulacion">Ponderada por la simulación</option></select><button id="genGo">Generar</button><span id="genOut"></span></div></div>`;
  $('btPage').innerHTML = h;
  $('btRun').onclick = () => {
    const w = Math.max(5, +$('btWin').value || 50); S.settings.btWin = w; saveSettings();
    $('btOut').innerHTML = gm.stages.map((st, si) => btTable(g, si, w)).join('');
  };
  $('genGo').onclick = () => { $('genOut').innerHTML = drawHTML(g, generate(g, $('genMode').value), false); };
}
function btResults(g, si, w) {
  const st = GAMES[g].stages[si], draws = stageDraws(g, si), n = st.balls.length, k = st.draw;
  const ids = Object.keys(ST.STRATEGIES); const res = ids.map(id => ST.backtest(draws, n, k, id, w));
  const mc = S.mc[g]; if (mc && mc.freq) { const f = mc.freq[si]; res.push(Object.assign(ST.backtest(draws, n, k, 'simulacion', w, (hist, nn, kk) => f.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, kk).map(x => x[1])), { strategy: 'simulacion' })); }
  return { st, res, draws };
}
function btTable(g, si, w) {
  const { st, res, draws } = btResults(g, si, w);
  if (draws.length <= w) return `<div class="empty">${st.label}: hacen falta más de ${w} sorteos (hay ${draws.length}). Baja la ventana o carga más histórico.</div>`;
  const name = id => (ST.STRATEGIES[id] || { name: 'Más frecuentes en la simulación' }).name;
  return `<div class="card"><h3>${st.label} · ${res[0].tests} sorteos evaluados · ${st.draw} de ${st.balls.length}</h3><table class="grid"><tr><th>Estrategia</th><th>Aciertos medios</th><th>Azar</th><th>Diferencia</th><th>z</th><th>p</th><th>Lectura</th></tr>${res.map(r => `<tr><td>${name(r.strategy)}</td><td class="n">${dec(r.mean, 3)}</td><td class="n">${dec(r.expected, 3)}</td><td class="n">${r.mean >= r.expected ? '+' : ''}${dec((r.mean / r.expected - 1) * 100, 1)} %</td><td class="n">${dec(r.z, 2)}</td><td class="n">${fmtP(r.p)}</td><td>${verdict(r.p)}</td></tr>`).join('')}</table><p class="hint">Con ${res.length} estrategias, la probabilidad de que alguna marque p < 0,05 solo por azar es de ${pct(1 - Math.pow(0.95, res.length), 0)}.</p></div>`;
}
function generate(g, mode) {
  const gm = GAMES[g];
  return gm.stages.map((st, si) => {
    const n = st.balls.length; let w = new Array(n).fill(1);
    if (mode === 'historico') { const f = ST.frequencies(stageDraws(g, si), n); w = f.map(v => v + 1); }
    if (mode === 'simulacion' && S.mc[g] && S.mc[g].freq) w = S.mc[g].freq[si].map(v => v + 1);
    const out = [], avail = [...Array(n).keys()];
    for (let i = 0; i < st.draw; i++) { const tot = avail.reduce((a, k) => a + w[k], 0); let r = Math.random() * tot, j = 0; for (; j < avail.length - 1; j++) { r -= w[avail[j]]; if (r <= 0) break; } out.push(avail.splice(j, 1)[0]); }
    return out;
  });
}

/* ---------------- motor de IA ---------------- */
function aiCfg(prov = S.settings.provider) {
  const s = S.settings;
  if (prov === 'anthropic') return { kind: 'anthropic', model: s.anthropicModel || 'claude-sonnet-5-5' };
  if (prov === 'openai') return { kind: 'openai', slot: 'cloud', baseUrl: s.openaiBase, model: s.openaiModel };
  if (prov === 'gemini') return { kind: 'openai', slot: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: s.geminiModel || 'gemini-3.8-flash' };
  if (prov === 'deepseek') return { kind: 'openai', slot: 'deepseek', baseUrl: 'https://api.deepseek.com', model: s.deepseekModel || 'deepseek-flash' };
  return { kind: 'openai', slot: 'local', baseUrl: s.localBase, model: s.localModel, noTools: !!s.localNoTools };
}
function aiReady() { const c = aiCfg(); if (c.kind === 'anthropic') return !!S.settings.anthropicKey; if (c.slot === 'gemini') return !!S.settings.geminiKey; if (c.slot === 'deepseek') return !!S.settings.deepseekKey; return !!(c.baseUrl && c.model); }

const SYSTEM = `Eres un asistente de investigación científica dentro de una aplicación que simula físicamente máquinas de sorteo neumáticas (ColorLoto, Baloto, Baloto Revancha y MiLoto en Colombia) y analiza sus resultados históricos.
Trabajas en español, con método: formula hipótesis, mide con las herramientas, reporta valores p y tamaños de efecto, y separa lo observado de lo inferido.
Hechos que debes respetar:
- No cambies parámetros físicos para que la simulación acierte más sorteos pasados: eso es ajustar ruido (887 mil simulaciones del bucle dieron exactamente lo del azar). Ajusta solo para igualar mediciones: video, especificaciones o comportamiento observado.
- El histórico se verifica contra baloto.com; no agregues sorteos que no hayas leído de la fuente oficial.
- Los sorteos oficiales están diseñados y auditados para ser aleatorios. Ninguna herramienta permite predecir un sorteo futuro concreto; el sistema físico es caótico (una diferencia de micrómetros cambia el resultado).
- Lo que sí puedes hacer: detectar desviaciones estadísticas en el histórico, calibrar la simulación para que su distribución se parezca a la real, estimar qué factores físicos (masa, tamaño, flujo de aire) serían compatibles con una desviación, y evaluar estrategias con backtesting sin mirar el futuro.
- Al hacer muchas pruebas, corrige por comparaciones múltiples (Bonferroni o similar) antes de declarar un hallazgo.
- Si propones combinaciones, deja claro que su probabilidad es la misma que cualquier otra.
- Cambia parámetros físicos solo dentro de rangos realistas y explica el motivo físico de cada cambio.
- No inventes resultados de sorteos: solo importa los que leas de una fuente y cita la URL.
Termina con un informe en markdown: resumen, método, resultados (tablas), limitaciones y siguientes pasos. Guárdalo con guardar_informe.`;

const gameEnum = { type: 'string', enum: GAME_IDS, description: 'colorloto, baloto, revancha o miloto' };
function agentTools(opts) {
  return [
    { name: 'resumen_historico', description: 'Cantidad de sorteos, rango de fechas y últimos 10 sorteos de un juego.', schema: { type: 'object', properties: { juego: gameEnum }, required: ['juego'] },
      run: ({ juego }) => { const H = S.history[juego]; return { sorteos: H.length, desde: H[0] && H[0].fecha, hasta: H.length && H[H.length - 1].fecha, ultimos: H.slice(-10).map(d => ({ fecha: d.fecha, sorteo: d.sorteo, balotas: d.stages.map((s, si) => s.map(k => GAMES[juego].stages[si].balls[k].name)) })) }; } },
    { name: 'analizar_historico', description: 'Pruebas estadísticas del histórico: uniformidad χ², balotas más y menos frecuentes con z, rezagos, repetición entre sorteos seguidos, pares; en ColorLoto además pesos por color y número, independencia color×número y masas compatibles.', schema: { type: 'object', properties: { juego: gameEnum }, required: ['juego'] },
      run: ({ juego }) => {
        const gm = GAMES[juego]; const out = {};
        gm.stages.forEach((st, si) => {
          const A = ST.analyzeStage(stageDraws(juego, si), st.balls.length, st.draw);
          const sorted = [...A.balls].sort((a, b) => b.z - a.z), nm = k => st.balls[k].name;
          out[st.id] = { sorteos: A.D, uniformidad: { chi2: +A.chi.toFixed(2), gl: A.df, p: +A.p.toFixed(4) }, mas_frecuentes: sorted.slice(0, 5).map(b => ({ balota: nm(b.key), veces: b.count, peso: +b.ratio.toFixed(3), z: +b.z.toFixed(2) })), menos_frecuentes: sorted.slice(-5).map(b => ({ balota: nm(b.key), veces: b.count, peso: +b.ratio.toFixed(3), z: +b.z.toFixed(2) })), repeticion_consecutiva: { media: +A.overlap.mean.toFixed(3), esperado: +A.overlap.expected.toFixed(3), p: +A.overlap.p.toFixed(4) }, mas_rezagadas: A.gap.map((v, k) => [v, k]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([v, k]) => ({ balota: nm(k), sorteos_sin_salir: v })) };
        });
        if (juego === 'colorloto') {
          const W = ST.colorlotoWeights(stageDraws('colorloto', 0)), sens = (S.calib.colorloto || {}).sens;
          const mC = sens ? ST.massFromRatios(W.colors, sens) : null, mN = sens ? ST.massFromRatios(W.numbers, sens) : null;
          out.pesos = { colores: W.colors.map((c, i) => ({ color: COLORLOTO_COLORS[i].name, veces: c.count, esperado: +c.expected.toFixed(1), peso: +c.ratio.toFixed(3), z: +c.z.toFixed(2), masa_compatible_pct: mC ? +mC[i].raw.toFixed(2) : null })), numeros: W.numbers.map((c, i) => ({ numero: i + 1, veces: c.count, peso: +c.ratio.toFixed(3), z: +c.z.toFixed(2), masa_compatible_pct: mN ? +mN[i].raw.toFixed(2) : null })), prueba_colores_p: +W.colorTest.p.toFixed(4), prueba_numeros_p: +W.numberTest.p.toFixed(4), independencia_color_numero_p: +W.independence.p.toFixed(4), sensibilidad_masa: sens ?? 'sin medir (usa medir_sensibilidad_masa)' };
        }
        return out;
      } },
    { name: 'descargar_resultados', description: 'Descarga sorteos nuevos desde baloto.com (o la fuente configurada) y los agrega al histórico.', schema: { type: 'object', properties: { juego: gameEnum, paginas: { type: 'integer', minimum: 1, maximum: 30 } }, required: ['juego'] },
      run: async ({ juego, paginas = 2 }) => { const logs = []; const r = await syncGame(juego, S.history[juego], { sources: S.settings.sources, maxPages: paginas, onLog: m => logs.push(m), aiExtract }); const a = addDraws(juego, r.added, null); await registrarYCalificar(); return { agregados: a.added, fallidos: r.failed.slice(0, 10), registro: logs.slice(-15) }; } },
    { name: 'leer_web', description: 'Lee el texto de una página web (http/https). Úsalo para consultar fuentes de resultados o documentación técnica.', schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
      run: async ({ url }) => { const r = await window.api.net.text(url); const doc = new DOMParser().parseFromString(r.text, 'text/html'); doc.querySelectorAll('script,style,noscript').forEach(e => e.remove()); return { estado: r.status, url: r.url, texto: doc.body.textContent.replace(/\s+/g, ' ').slice(0, 15000) }; } },
    { name: 'importar_sorteos', description: 'Agrega sorteos leídos de una fuente al histórico. Cada sorteo: fecha AAAA-MM-DD, número de sorteo y texto con las balotas (ColorLoto: "6 rojo, 6 verde, ..."; Baloto: "17 12 31 28 11, 15").', schema: { type: 'object', properties: { juego: gameEnum, fuente_url: { type: 'string' }, sorteos: { type: 'array', items: { type: 'object', properties: { fecha: { type: 'string' }, sorteo: { type: 'integer' }, texto: { type: 'string' } }, required: ['texto'] } } }, required: ['juego', 'sorteos', 'fuente_url'] },
      run: ({ juego, sorteos, fuente_url }) => { const ok = [], bad = []; for (const s of sorteos) { const r = parseDrawLine(GAMES[juego], s.texto); if (r) ok.push({ fecha: s.fecha || null, sorteo: s.sorteo || null, stages: r.stages, url: fuente_url }); else bad.push(s.texto); } const a = addDraws(juego, ok, 'agente'); return { agregados: a.added, repetidos: a.dup, no_reconocidos: bad.slice(0, 10) }; } },
    { name: 'leer_parametros', description: 'Parámetros físicos actuales de la simulación de un juego, con sus rangos permitidos y el ambiente calculado.', schema: { type: 'object', properties: { juego: gameEnum }, required: ['juego'] },
      run: ({ juego }) => { const p = S.params[juego], f = forceTable(p); return { parametros: Object.fromEntries(Object.keys(PBOUNDS).map(k => [k, p[k]])), rangos: PBOUNDS, forma_de_carga: p.loadMode, masas_ajustadas: Object.keys(p.massOffsets || {}).length, ambiente: { densidad_aire: +f.env.rho.toFixed(4), gravedad: +f.env.g.toFixed(4), velocidad_terminal_balota: +f.vt.toFixed(2) } }; } },
    { name: 'ajustar_parametros', description: 'Propone o aplica cambios a parámetros físicos (dentro de los rangos). Si el usuario no autorizó cambios automáticos, quedan como propuesta para que los apruebe.', schema: { type: 'object', properties: { juego: gameEnum, cambios: { type: 'object', additionalProperties: { type: 'number' } }, motivo: { type: 'string' } }, required: ['juego', 'cambios', 'motivo'] },
      run: ({ juego, cambios, motivo }) => {
        const clean = {}, rech = {};
        for (const [k, v] of Object.entries(cambios || {})) { const b = PBOUNDS[k]; if (b && typeof v === 'number' && v >= b[0] && v <= b[1]) clean[k] = v; else rech[k] = v; }
        const prop = { id: Date.now().toString(36), juego, cambios: clean, motivo, creado: new Date().toISOString() };
        const medido = /video|medici|especific|observa|calibra/i.test(motivo || '');
        if (opts.apply && medido) { Object.assign(S.params[juego], clean); saveParams(juego); if (juego === S.game) renderParams(); return { aplicado: clean, rechazados: rech }; }
        S.proposals.unshift(prop); window.api.store.set('proposals', S.proposals); renderProposals(); return { propuesta_pendiente: clean, rechazados: rech, nota: 'Quedó como propuesta: el usuario debe aprobarla.' };
      } },
    { name: 'verificacion_prospectiva', description: 'Resultado de las predicciones registradas ANTES de cada sorteo (con huella) y calificadas cuando salió: aciertos por modelo frente al azar y e-valores (evidencia contra el azar si ≥ 20).', schema: { type: 'object', properties: { juego: gameEnum }, required: ['juego'] },
      run: ({ juego }) => { const R = resumenPrereg(juego); return { calificadas: R.evaluados, pendientes: R.pendientes, e_combinado: +R.eCombinado.toFixed(4), modelos: R.resumen.map(x => ({ modelo: x.nombre, sorteos: x.sorteos, aciertos_medios: x.media == null ? null : +x.media.toFixed(3), azar: +x.azar.toFixed(3), e_valor: +x.e.toFixed(4) })) }; } },
    { name: 'simular', description: 'Corre N sorteos simulados completos con los parámetros actuales (o con cambios temporales) y devuelve: comparación de distribución simulada vs real (χ² de homogeneidad), influencia del orden de ingreso, casos guardados que coinciden con sorteos reales. Cada sorteo tarda ~1 s.', schema: { type: 'object', properties: { juego: gameEnum, n: { type: 'integer', minimum: 10, maximum: 2000 }, cambios_temporales: { type: 'object', additionalProperties: { type: 'number' } } }, required: ['juego', 'n'] },
      run: async ({ juego, n, cambios_temporales }) => { const p = Object.assign({}, S.params[juego], cambios_temporales || {}); const r = await runMC(juego, n, p, { tag: 'agente', onProg: d => opts.onProg && opts.onProg(`simulando ${d.i}/${d.n}`) }); if (r.error) return { error: r.error }; if (!cambios_temporales) { S.mc[juego] = r; window.api.store.set('mc-' + juego, r); } return mcSummary(juego, r); } },
    { name: 'medir_sensibilidad_masa', description: 'ColorLoto: mide con la simulación cuánto cambia la frecuencia de un color al aumentar su masa (necesario para traducir pesos estadísticos a masas). Tarda varios minutos.', schema: { type: 'object', properties: { n: { type: 'integer', minimum: 50, maximum: 1000 } } },
      run: async ({ n = 150 }) => { const c = await measureSensitivity(n); return { cambio_de_frecuencia_por_1pct_de_masa: c.sens, detalle: c.detalle, sorteos_por_escenario: n }; } },
    { name: 'aplicar_masas_colorloto', description: 'ColorLoto: aplica a la simulación las masas por balota estimadas del histórico (encogidas por su incertidumbre). Requiere sensibilidad medida.', schema: { type: 'object', properties: {} },
      run: () => { if (!opts.apply) return { nota: 'Requiere aprobación del usuario: se dejó como propuesta.', propuesta: (S.proposals.unshift({ id: Date.now().toString(36), juego: 'colorloto', cambios: { masas_desde_historico: 1 }, motivo: 'Aplicar masas por balota estimadas del histórico', creado: new Date().toISOString() }), window.api.store.set('proposals', S.proposals), renderProposals(), true) }; return { balotas_ajustadas: applyColorlotoMasses() }; } },
    { name: 'backtest', description: 'Evalúa estrategias (calientes, frías, rezagadas, repetir, aleatoria, simulación) con validación walk-forward y devuelve aciertos medios frente al azar con valor p.', schema: { type: 'object', properties: { juego: gameEnum, ventana: { type: 'integer', minimum: 5, maximum: 2000 } }, required: ['juego'] },
      run: ({ juego, ventana = 50 }) => GAMES[juego].stages.map((st, si) => { const { res, draws } = btResults(juego, si, ventana); return { etapa: st.label, sorteos: draws.length, resultados: res.map(r => ({ estrategia: r.strategy, evaluados: r.tests, aciertos_medios: +r.mean.toFixed(4), azar: +r.expected.toFixed(4), z: +r.z.toFixed(2), p: +r.p.toFixed(4) })) }; }) },
    { name: 'modelo_probabilistico', description: 'Calcula los tres modelos de probabilidad por balota para el próximo sorteo (previo sin simular, simulación física, conjunto bayesiano) y su desempeño fuera de muestra en bits por sorteo frente al azar.', schema: { type: 'object', properties: { juego: gameEnum, alfa: { type: 'number', minimum: 0, maximum: 5000 } }, required: ['juego'] },
      run: async ({ juego, alfa = 50 }) => { const R = await computePredictions(juego, alfa); if (R.error) return { error: R.error }; return R.stages.map((M, si) => { const st = GAMES[juego].stages[si]; return { etapa: st.label, modelos: Object.fromEntries(Object.entries(M).map(([id, m]) => [id, { nombre: m.name, bits_por_sorteo_vs_azar: m.score ? +m.score.bits.toFixed(5) : null, error_estandar: m.score ? +m.score.se.toFixed(5) : null, sorteos_evaluados: m.score ? m.score.tests : 0, top: m.top.map(k => st.balls[k].name), prob_top_vs_azar: +m.vsUniform.toFixed(4), tau: m.tau }])) }; }); } },
    { name: 'analizar_ambiente', description: 'Prueba si los resultados dependen de la temperatura o la presión del día del sorteo (χ² por tercios y correlación con la suma). Usa los sorteos con ambiente registrado.', schema: { type: 'object', properties: { juego: gameEnum }, required: ['juego'] },
      run: ({ juego }) => GAMES[juego].stages.map((st, si) => ({ etapa: st.label, ...ST.envTests(S.history[juego].filter(d => d.env && d.stages[si]).map(d => ({ stage: d.stages[si], env: d.env })), st.balls.length, st.draw, juego === 'colorloto' && si === 0) })) },
    { name: 'medir_video', description: 'Usa Gemini para medir en un video público de YouTube de un sorteo: altura máxima y media de las balotas, % en el aire, tiempo hasta la primera extracción y entre extracciones. Guarda la observación para calibrar.', schema: { type: 'object', properties: { juego: gameEnum, etapa: { type: 'integer', minimum: 0, maximum: 1 }, url: { type: 'string' } }, required: ['juego', 'url'] },
      run: async ({ juego, etapa = 0, url }) => { if (!S.settings.geminiKey) return { error: 'Falta la clave de Gemini.' }; return await geminiMeasure(juego, etapa, url); } },
    { name: 'comportamiento_simulado', description: 'Mide en la simulación actual las mismas métricas visuales (altura máxima y media, % en el aire, tiempos) y las compara con la observación guardada del video.', schema: { type: 'object', properties: { juego: gameEnum, etapa: { type: 'integer', minimum: 0, maximum: 1 } }, required: ['juego'] },
      run: async ({ juego, etapa = 0 }) => { const m = await workerTask({ type: 'behavior', game: juego, stage: etapa, params: JSON.parse(JSON.stringify(S.params[juego])) }); return { simulacion: m, observado_en_video: obsOf(juego, GAMES[juego].stages[etapa].id) }; } },
    { name: 'ajustar_a_video', description: 'Busca soplador, turbulencia, recirculación y tiempos que reproduzcan lo observado en video (requiere una observación guardada). Los cambios quedan como propuesta salvo autorización.', schema: { type: 'object', properties: { juego: gameEnum, etapa: { type: 'integer', minimum: 0, maximum: 1 } }, required: ['juego'] },
      run: async ({ juego, etapa = 0 }) => {
        const o = obsOf(juego, GAMES[juego].stages[etapa].id); if (o.alturaMax == null && o.enAire == null) return { error: 'No hay observación de video guardada para esta máquina.' };
        const r = await workerTask({ type: 'fit', game: juego, stage: etapa, params: JSON.parse(JSON.stringify(S.params[juego])), obs: { alturaMax: o.alturaMax ?? null, alturaMedia: o.alturaMedia ?? null, enAire: o.enAire ?? null, primera: o.primera ?? null, entre: o.entre ?? null } }, d => opts.onProg && d.type === 'fitprog' && opts.onProg(`ajustando: ${d.evals} simulaciones`));
        if (opts.apply) { Object.assign(S.params[juego], r.cambios); saveParams(juego); if (juego === S.game) renderParams(); return Object.assign({ aplicado: true }, r); }
        S.proposals.unshift({ id: Date.now().toString(36), juego, cambios: r.cambios, motivo: `Ajuste a video: altura máx ${dec((o.alturaMax ?? 0) * 100, 0)} %, en el aire ${dec((o.enAire ?? 0) * 100, 0)} % (error ${dec(r.error, 4)})`, creado: new Date().toISOString() }); window.api.store.set('proposals', S.proposals); renderProposals();
        return Object.assign({ propuesta_pendiente: true }, r);
      } },
    { name: 'informe_tendencias', description: 'Regenera el informe de tendencias de todos los juegos (pruebas con corrección por pruebas múltiples, estrategias, modelo) y devuelve las alertas y el resumen.', schema: { type: 'object', properties: {} },
      run: async () => { await refreshTrend(); const T = S.trend; return { fecha: T.fecha, sorteos: T.total, alertas: T.alertas, juegos: T.juegos.map(j => ({ juego: j.juego, sorteos: j.sorteos, pruebas_con_p_menor_0_05: j.tests.filter(t => t.p < 0.05).map(t => t.prueba), alertas: j.tests.filter(t => t.alerta).map(t => t.prueba) })) }; } },
    { name: 'exportar_excel', description: 'Escribe el histórico completo y el informe de tendencias en los dos libros de Excel (mismo formato que los del usuario) en la carpeta configurada.', schema: { type: 'object', properties: {} },
      run: async () => { const ax = S.settings.excelAuto || {}; if (!ax.folder) return { error: 'No hay carpeta configurada: el usuario debe elegirla en Análisis → Informe de tendencias.' }; const r = await exportExcelNow(ax.folder); return r || { error: 'No se exportó.' }; } },
    { name: 'casos_guardados', description: 'Resumen de los casos de simulación que coincidieron con sorteos reales: cuántos, aciertos, orden de ingreso y altura inicial de las balotas extraídas.', schema: { type: 'object', properties: { juego: gameEnum, limite: { type: 'integer' } }, required: ['juego'] },
      run: ({ juego, limite = 15 }) => { const L = S.cases[juego]; const loads = L.flatMap(c => c.carga || []); return { total: L.length, orden_medio_ingreso: loads.length ? +(loads.reduce((a, b) => a + b, 0) / loads.length + 1).toFixed(2) : null, esperado_sin_influencia: (GAMES[juego].stages[0].balls.length + 1) / 2, mejores: L.slice().sort((a, b) => b.best - a.best).slice(0, limite).map(c => ({ semilla: c.seed, aciertos: c.best, coincide_con: c.matches[0] && { sorteo: c.matches[0].sorteo, fecha: c.matches[0].fecha }, simulado: c.stages.map((s, si) => s.map(k => GAMES[juego].stages[si].balls[k].name)), orden_ingreso: (c.carga || []).map(x => x + 1) })) }; } },
    { name: 'guardar_informe', description: 'Guarda el informe final en markdown en la carpeta de informes.', schema: { type: 'object', properties: { titulo: { type: 'string' }, markdown: { type: 'string' } }, required: ['titulo', 'markdown'] },
      run: async ({ titulo, markdown }) => { const f = await window.api.report.save(titulo, markdown); opts.onReport && opts.onReport(markdown); return { guardado_en: f }; } },
  ];
}

const PRESETS = {
  actualizar: { label: 'Actualizar histórico y analizar', task: (g) => `Descarga los sorteos nuevos de todos los juegos, regenera el informe de tendencias, exporta los Excel si hay carpeta configurada, y redacta un informe de lo que cambió respecto a lo esperado por azar (empieza por ${GAMES[g].name}).` },
  calibrar: { label: 'Calibrar la simulación', task: (g) => `Compara la distribución de la simulación de ${GAMES[g].name} con el histórico real. Corre simulaciones (empieza con 150), y si difieren, ajusta parámetros físicos con justificación y vuelve a medir. Máximo 4 iteraciones. Informa qué parámetros acercan simulación y realidad.` },
  pesos: { label: 'Investigar pesos por color y número (ColorLoto)', task: () => 'Investiga si en ColorLoto algún color o número sale más o menos de lo esperado. Analiza el histórico, mide la sensibilidad masa→frecuencia si no está medida, estima las masas compatibles, corrige por comparaciones múltiples y concluye si hay evidencia física de sesgo. Si la hay, propone aplicar las masas a la simulación y verifica con una simulación.' },
  casos: { label: 'Estudiar casos que coincidieron', task: (g) => `Corre 300 simulaciones de ${GAMES[g].name}, luego estudia los casos guardados que coincidieron con sorteos reales: ¿el orden de ingreso o la altura de reposo de las balotas extraídas difiere de lo esperado sin influencia? Informa con pruebas estadísticas.` },
  modelos: { label: 'Modelos probabilísticos', task: (g) => `Corre 300 simulaciones de ${GAMES[g].name} y calcula los modelos probabilísticos (previo, simulación y conjunto). Compara su desempeño fuera de muestra y explica qué tan lejos están del azar.` },
  video: { label: 'Calibrar con un video (Gemini)', task: (g) => `Calibra la simulación de ${GAMES[g].name} con video. Si hay observación guardada, compárala con la simulación; si no, pídeme el enlace de un video individual. Luego ajusta parámetros a lo observado y verifica con comportamiento_simulado. Informa qué tan parecida queda.` },
  ambiente: { label: 'Ambiente vs resultados', task: (g) => `Analiza si los resultados de ${GAMES[g].name} dependen de la temperatura o la presión del día (analizar_ambiente) y, si hay simulación, compárala usando el ambiente real. Concluye con cautela.` },
  backtest: { label: 'Backtesting completo', task: (g) => `Ejecuta backtesting de ${GAMES[g].name} con ventanas de 20, 50 y 100 sorteos. Resume si alguna estrategia supera al azar tras corregir por comparaciones múltiples.` },
};

/* ---------------- vista del agente ---------------- */
let agentSignal = null, lastReport = '';
function md(t) {
  const lines = esc(t).split('\n'); let h = '', inTable = false, inList = false;
  for (const l of lines) {
    if (/^\s*\|/.test(l)) { if (/^\s*\|\s*-/.test(l)) continue; if (!inTable) { h += '<table>'; inTable = true; } h += '<tr>' + l.trim().replace(/^\||\|$/g, '').split('|').map(c => `<td>${c.trim()}</td>`).join('') + '</tr>'; continue; }
    if (inTable) { h += '</table>'; inTable = false; }
    if (/^\s*[-*] /.test(l)) { if (!inList) { h += '<ul>'; inList = true; } h += `<li>${l.replace(/^\s*[-*] /, '')}</li>`; continue; }
    if (inList) { h += '</ul>'; inList = false; }
    const m = l.match(/^(#{1,3}) (.*)/); if (m) { h += `<h${m[1].length + 1}>${m[2]}</h${m[1].length + 1}>`; continue; }
    h += l.trim() ? `<p>${l}</p>` : '';
  }
  if (inTable) h += '</table>'; if (inList) h += '</ul>';
  return h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
}
function renderAgent() {
  const s = S.settings, a = s.autoAgent;
  const provLabel = { anthropic: 'Nube · Anthropic (Claude)', gemini: 'Nube · Google Gemini', deepseek: 'Nube · DeepSeek', openai: 'Nube · compatible con OpenAI', local: 'Local · LM Studio / Ollama' };
  let h = `<div class="page-head"><h1>Agente de investigación</h1><p class="lead">Un motor de IA (en la nube o local) usa las herramientas de la app: descarga resultados, corre pruebas estadísticas y simulaciones, propone ajustes físicos y redacta informes. ${aiReady() ? '' : '<span class="warn">Configura un motor en Configuración para empezar.</span>'}</p></div>
  <div class="agent-grid"><div class="card"><h3>Tarea</h3>
    <div class="row"><label>Motor <select id="agProv">${Object.entries(provLabel).map(([k, v]) => `<option value="${k}" ${k === s.provider ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <div class="presets" style="margin:10px 0">${Object.entries(PRESETS).map(([k, p]) => `<button data-preset="${k}">${p.label}</button>`).join('')}</div>
    <textarea id="agTask" rows="6">${esc(PRESETS.actualizar.task(S.game))}</textarea>
    <div class="row"><label class="chk"><input type="checkbox" id="agApply" ${a.apply ? 'checked' : ''}> Aplicar cambios de parámetros sin pedir aprobación</label></div>
    <div class="row"><button class="primary" id="agRun">Iniciar</button><button id="agStop" disabled>Detener</button><span class="hint" id="agState"></span></div>
    <h3 style="margin-top:16px">Modo autónomo</h3>
    <p class="hint">Mientras la app esté abierta, repite una tarea cada cierto tiempo (por ejemplo, después de cada sorteo).</p>
    <div class="row"><label class="chk"><input type="checkbox" id="auOn" ${a.enabled ? 'checked' : ''}> Activado</label><label>cada <input type="number" id="auMin" min="15" max="10080" value="${a.minutes}"> min</label><select id="auPreset">${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}" ${k === a.preset ? 'selected' : ''}>${p.label}</option>`).join('')}</select></div>
    <p class="hint">Última ejecución: ${a.last ? new Date(a.last).toLocaleString('es-CO') : 'nunca'}.</p>
    <h3 style="margin-top:16px">Propuestas pendientes</h3><div id="proposals"></div></div>
    <div class="card"><h3>Actividad</h3><div class="events" id="agEvents"><p class="hint">Sin actividad en esta sesión.</p></div><h3 style="margin-top:14px">Informe</h3><div class="md" id="agReport">${lastReport ? md(lastReport) : '<p class="hint">El informe aparece aquí al terminar. Todos quedan guardados en la carpeta de datos.</p>'}</div><div class="row"><button id="agReports">Ver informes anteriores</button></div></div></div>`;
  $('agentPage').innerHTML = h; renderProposals();
  $('agProv').onchange = (e) => { s.provider = e.target.value; saveSettings(); };
  document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => { $('agTask').value = PRESETS[b.dataset.preset].task(S.game); });
  $('agApply').onchange = (e) => { a.apply = e.target.checked; saveSettings(); };
  $('auOn').onchange = (e) => { a.enabled = e.target.checked; saveSettings(); };
  $('auMin').onchange = (e) => { a.minutes = Math.max(15, +e.target.value || 360); saveSettings(); };
  $('auPreset').onchange = (e) => { a.preset = e.target.value; saveSettings(); };
  $('agRun').onclick = () => startAgent($('agTask').value);
  $('agStop').onclick = () => { if (agentSignal) agentSignal.stop = true; if (runMC.active) runMC.active.postMessage({ type: 'stop' }); };
  $('agReports').onclick = async () => { const L = await window.api.report.list(); $('agReport').innerHTML = L.length ? L.slice(0, 20).map(r => `<details><summary class="mono">${esc(r.name)}</summary>${md(r.text)}</details>`).join('') : '<p class="hint">No hay informes guardados.</p>'; };
  if (S.agentRunning) { $('agRun').disabled = true; $('agStop').disabled = false; }
}
function renderProposals() {
  const el = $('proposals'); if (!el) return;
  el.innerHTML = S.proposals.length ? S.proposals.map(p => `<div class="proposal"><div><b>${GAMES[p.juego].name}</b> · ${esc(Object.entries(p.cambios).map(([k, v]) => `${k} = ${v}`).join(', '))}</div><div class="hint">${esc(p.motivo)}</div><div class="row"><button class="primary" data-ok="${p.id}">Aplicar</button><button data-no="${p.id}">Descartar</button></div></div>`).join('') : '<p class="hint">Ninguna.</p>';
  el.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => {
    const p = S.proposals.find(x => x.id === b.dataset.ok);
    if (p.cambios.masas_desde_historico) applyColorlotoMasses(); else { Object.assign(S.params[p.juego], p.cambios); saveParams(p.juego); }
    S.proposals = S.proposals.filter(x => x !== p); window.api.store.set('proposals', S.proposals); renderProposals(); renderParams(); toast('Cambios aplicados.');
  });
  el.querySelectorAll('[data-no]').forEach(b => b.onclick = () => { S.proposals = S.proposals.filter(x => x.id !== b.dataset.no); window.api.store.set('proposals', S.proposals); renderProposals(); });
}
async function startAgent(task, auto = false) {
  if (S.agentRunning) return;
  if (!aiReady()) { toast('Configura un motor de IA en Configuración.'); return; }
  S.agentRunning = true; agentSignal = {};
  const evEl = () => $('agEvents');
  const push = (cls, txt) => { const e = evEl(); if (!e) return; if (e.firstElementChild && e.firstElementChild.tagName === 'P') e.innerHTML = ''; e.insertAdjacentHTML('beforeend', `<div class="ev ${cls}">${cls === 'text' ? md(txt) : esc(txt)}</div>`); e.scrollTop = 1e9; };
  if ($('agRun')) { $('agRun').disabled = true; $('agStop').disabled = false; }
  const state = (t) => { if ($('agState')) $('agState').textContent = t; };
  state('Trabajando…'); push('tool', `${auto ? 'Ejecución automática · ' : ''}${new Date().toLocaleTimeString('es-CO')} · ${aiCfg().model || aiCfg().kind}`);
  try {
    const final = await runAgent({
      cfg: aiCfg(), system: SYSTEM, task: `Juego activo en la app: ${GAMES[S.game].name} (${S.game}). Fecha: ${new Date().toISOString().slice(0, 10)}.\n\n${task}`, signal: agentSignal, maxSteps: 30,
      tools: agentTools({ apply: S.settings.autoAgent.apply, onProg: state, onReport: (m) => { lastReport = m; if ($('agReport')) $('agReport').innerHTML = md(m); } }),
      onEvent: (ev) => {
        if (ev.type === 'tool') push('tool', `→ ${ev.name} ${JSON.stringify(ev.args).slice(0, 300)}`);
        if (ev.type === 'result') push('', `← ${ev.name}: ${JSON.stringify(ev.result).slice(0, 400)}`);
        if (ev.type === 'error') push('error', `${ev.name}: ${ev.message}`);
        if (ev.type === 'text') push('text', ev.text);
      },
    });
    if (final && !lastReport) { lastReport = final; if ($('agReport')) $('agReport').innerHTML = md(final); }
    state('Terminado.');
  } catch (e) { push('error', e.message); state('Se detuvo por un error.'); }
  S.agentRunning = false; agentSignal = null;
  if ($('agRun')) { $('agRun').disabled = false; $('agStop').disabled = true; }
  renderGames();
}
setInterval(() => {
  const a = S.settings.autoAgent; if (!a || !a.enabled || S.agentRunning || !aiReady()) return;
  if (Date.now() - (a.last || 0) >= a.minutes * 60000) { a.last = Date.now(); saveSettings(); startAgent(PRESETS[a.preset].task(S.game), true); }
}, 30000);

/* ---------------- configuración ---------------- */
function renderConfig() {
  const s = S.settings;
  const src = (g, k) => esc(((s.sources || {})[g] || {})[k] ?? DEFAULT_SOURCES[g][k]);
  let h = `<div class="page-head"><h1>Configuración</h1><p class="lead">Las claves se guardan cifradas con el almacén seguro del sistema operativo y solo se envían al proveedor que configures.</p></div>
  <div class="card"><h2>Motor en la nube · Anthropic</h2><div class="form" style="margin-top:10px"><span>Clave de API</span><input type="password" id="cfAKey" value="${esc(s.anthropicKey || '')}" placeholder="sk-ant-…"><span>Modelo</span><input type="text" id="cfAModel" value="${esc(s.anthropicModel || 'claude-sonnet-5-5')}"></div><p class="hint">Modelos: claude-sonnet-5-5 (equilibrado), claude-opus-5-5 (más capaz), claude-haiku-5-5 (más rápido).</p></div>
  <div class="card"><h2>Motor en la nube · Google Gemini</h2><div class="form" style="margin-top:10px"><span>Clave de API</span><input type="password" id="cfGKey" value="${esc(s.geminiKey || '')}" placeholder="AIza…"><span>Modelo</span><div class="row" style="margin:0"><input type="text" id="cfGModel" value="${esc(s.geminiModel || 'gemini-3.8-flash')}" style="flex:1"><button data-list="gemini">Listar modelos</button></div></div><p class="hint">Gemini también analiza los videos públicos de YouTube en Calibración. Clave en aistudio.google.com.</p><div class="hint" data-models="gemini"></div></div>
  <div class="card"><h2>Motor en la nube · DeepSeek</h2><div class="form" style="margin-top:10px"><span>Clave de API</span><input type="password" id="cfDKey" value="${esc(s.deepseekKey || '')}" placeholder="sk-…"><span>Modelo</span><div class="row" style="margin:0"><input type="text" id="cfDModel" value="${esc(s.deepseekModel || 'deepseek-flash')}" style="flex:1"><button data-list="deepseek">Listar modelos</button></div></div><p class="hint">Modelos: deepseek-flash (rápido) y deepseek-v4-pro. Clave en platform.deepseek.com.</p><div class="hint" data-models="deepseek"></div></div>
  <div class="card"><h2>Motor en la nube · compatible con OpenAI</h2><div class="form" style="margin-top:10px"><span>URL base</span><input type="text" id="cfOBase" value="${esc(s.openaiBase || '')}"><span>Clave de API</span><input type="password" id="cfOKey" value="${esc(s.openaiKey || '')}"><span>Modelo</span><input type="text" id="cfOModel" value="${esc(s.openaiModel || '')}"></div></div>
  <div class="card"><h2>Motor local</h2><div class="form" style="margin-top:10px"><span>URL base</span><input type="text" id="cfLBase" value="${esc(s.localBase || '')}"><span>Clave (opcional)</span><input type="password" id="cfLKey" value="${esc(s.localKey || '')}"><span>Modelo</span><div class="row" style="margin:0"><input type="text" id="cfLModel" value="${esc(s.localModel || '')}" style="flex:1"><button id="cfLList">Listar modelos</button></div><span></span><label class="chk"><input type="checkbox" id="cfLNo" ${s.localNoTools ? 'checked' : ''}> El modelo no admite herramientas (usar protocolo JSON)</label></div>
  <p class="hint">LM Studio: http://localhost:1234/v1 · Ollama: http://localhost:11434/v1 · cualquier servidor con la API de OpenAI (incluido un núcleo de IA propio).</p><div class="hint" id="cfLModels"></div></div>
  <div class="card"><h2>Fuentes de resultados</h2><p class="hint">Plantillas de URL: {page} es el número de página del listado y {n} el número de sorteo. Cámbialas si el sitio oficial modifica sus direcciones.</p><div class="form" style="margin-top:10px">${GAME_IDS.map(g => `<span>${GAMES[g].name} · listado</span><input type="text" data-src="${g}:list" value="${src(g, 'list')}"><span>${GAMES[g].name} · sorteo</span><input type="text" data-src="${g}:detail" value="${src(g, 'detail')}">`).join('')}</div></div>
  <div class="card"><h2>Casos de estudio</h2><p class="hint">Aciertos mínimos con algún sorteo real para guardar una simulación.</p><div class="form" style="margin-top:10px">${GAME_IDS.map(g => `<span>${GAMES[g].name}</span><input type="number" data-min="${g}" min="1" max="${GAMES[g].stages[0].draw}" value="${(s.minHits || {})[g] ?? DEFAULT_MIN_HITS[g]}">`).join('')}</div></div>
  <div class="card"><h2>Datos</h2><p class="hint" id="cfFolder"></p><div class="row"><button id="cfOpen">Abrir carpeta de datos</button></div></div>
  <div class="row"><button class="primary" id="cfSave">Guardar configuración</button><span class="hint" id="cfMsg"></span></div>`;
  $('configPage').innerHTML = h;
  window.api.data.folder().then(f => $('cfFolder').textContent = 'Histórico, parámetros, casos e informes se guardan en: ' + f);
  $('cfOpen').onclick = () => window.api.data.open();
  $('cfLList').onclick = async () => { try { const L = await window.api.ai.models({ baseUrl: $('cfLBase').value, slot: 'local' }); $('cfLModels').innerHTML = L.length ? 'Disponibles: ' + L.map(m => `<button data-m="${esc(m)}">${esc(m)}</button>`).join(' ') : 'El servidor no informó modelos.'; document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { $('cfLModel').value = b.dataset.m; }); } catch (e) { $('cfLModels').textContent = 'No se pudo conectar: ' + e.message; } };
  document.querySelectorAll('[data-list]').forEach(b => b.onclick = async () => {
    const slot = b.dataset.list, out = document.querySelector(`[data-models="${slot}"]`);
    s[slot + 'Key'] = $(slot === 'gemini' ? 'cfGKey' : 'cfDKey').value.trim(); await window.api.settings.set(s);
    try { const L = await window.api.ai.models(Object.assign(aiCfg(slot), {})); out.innerHTML = L.length ? 'Disponibles: ' + L.slice(0, 40).map(m => `<button data-pick="${slot}" data-m="${esc(m.replace(/^models\//, ''))}">${esc(m.replace(/^models\//, ''))}</button>`).join(' ') : 'Sin modelos informados.'; out.querySelectorAll('[data-pick]').forEach(x => x.onclick = () => { $(slot === 'gemini' ? 'cfGModel' : 'cfDModel').value = x.dataset.m; }); }
    catch (e) { out.textContent = 'No se pudo consultar: ' + e.message; }
  });
  $('cfSave').onclick = () => {
    Object.assign(s, { geminiKey: $('cfGKey').value.trim(), geminiModel: $('cfGModel').value.trim(), deepseekKey: $('cfDKey').value.trim(), deepseekModel: $('cfDModel').value.trim(), anthropicKey: $('cfAKey').value.trim(), anthropicModel: $('cfAModel').value.trim(), openaiBase: $('cfOBase').value.trim(), openaiKey: $('cfOKey').value.trim(), openaiModel: $('cfOModel').value.trim(), localBase: $('cfLBase').value.trim(), localKey: $('cfLKey').value.trim(), localModel: $('cfLModel').value.trim(), localNoTools: $('cfLNo').checked });
    s.sources = s.sources || {}; document.querySelectorAll('[data-src]').forEach(i => { const [g, k] = i.dataset.src.split(':'); s.sources[g] = s.sources[g] || {}; s.sources[g][k] = i.value.trim(); });
    s.minHits = s.minHits || {}; document.querySelectorAll('[data-min]').forEach(i => { s.minHits[i.dataset.min] = Math.max(1, +i.value || DEFAULT_MIN_HITS[i.dataset.min]); });
    saveSettings(); $('cfMsg').textContent = 'Guardado.';
  };
}


/* ---------------- bucle de situaciones (explorador) ---------------- */
const EXDEF = { vars: null, exploit: 60, saveMin: 3, verifyMin: null, R: 30, notifyMin: null, days: 'todos', desde: '', hasta: '', sorteo: '' };
const EX = { on: false, g: null, workers: [], vq: [], verifying: new Set(), lastSave: 0, lastUI: 0, t0: 0, sims0: 0, ctxCache: {} };
const exStore = (g) => S.ex[g] = S.ex[g] || { cfg: JSON.parse(JSON.stringify(EXDEF)), sims: 0, byHits: [], superN: 0, superOk: 0, perTarget: {}, elites: {}, timeMs: 0, seedNext: (Date.now() % 1000000) + 1 };
const exVars = (g) => { const st = exStore(g); if (!st.cfg.vars) st.cfg.vars = EXPLORE_VARS.map(v => Object.assign({}, v)); return st.cfg.vars; };
const exK = (g) => GAMES[g].stages[0].draw;
const exVerifyMin = (g) => exStore(g).cfg.verifyMin ?? exK(g) - 1;
const exNotifyMin = (g) => exStore(g).cfg.notifyMin ?? exK(g) - 1;
function dayCtx(g, d) {
  const key = `${g}:${d.sorteo}:${d.fecha}`;
  if (EX.ctxCache[key]) return EX.ctxCache[key];
  const sky = d.fecha ? skyAt(bogotaDate(d.fecha, DRAW_TIME[g])) : {};
  return (EX.ctxCache[key] = Object.assign({}, sky, d.env && d.env.tempC != null ? { tempC: d.env.tempC } : {}, d.env && d.env.presKPa ? { presKPa: d.env.presKPa } : {}));
}
function exTargets(g) {
  const c = exStore(g).cfg; let L = S.history[g].filter(d => d.stages && d.stages[0] && d.stages[0].length === exK(g));
  if (c.days === 'rango') L = L.filter(d => d.fecha && (!c.desde || d.fecha >= c.desde) && (!c.hasta || d.fecha <= c.hasta));
  if (c.days === 'sorteos') { const set = new Set(String(c.sorteo).split(/[\s,;]+/).filter(Boolean).map(Number)); L = L.filter(d => set.has(d.sorteo)); }
  return L.map(d => ({ id: 's' + (d.sorteo || d.id), sorteo: d.sorteo, fecha: d.fecha, stages: d.stages, ctx: dayCtx(g, d) }));
}
const exRows = (g) => (S.sit[g] = S.sit[g] || []);
function exSave(g, force) {
  if (!force && Date.now() - EX.lastSave < 5000) return; EX.lastSave = Date.now();
  window.api.store.set('explorador-' + g, exStore(g)); window.api.store.set('situaciones-' + g, exRows(g));
}
function exStart() {
  const g = S.game, targets = exTargets(g);
  if (!targets.length) return toast('No hay sorteos reales en la selección de días.');
  if (!exVars(g).some(v => v.on)) return toast('Elige al menos una variable para variar.');
  EX.on = true; EX.g = g; EX.t0 = Date.now(); EX.sims0 = exStore(g).sims; EX.targets = targets;
  const W = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  EX.workers = Array.from({ length: W }, () => { const w = new Worker('mc-worker.js', { type: 'module' }); w.onmessage = (e) => exOnMsg(w, e.data); exNext(w); return w; });
  renderExplorer();
}
function exStop() { EX.on = false; for (const w of EX.workers) w.terminate(); EX.workers = []; EX.verifying.clear(); if (EX.g) { const st = exStore(EX.g); st.timeMs += Date.now() - EX.t0; exSave(EX.g, true); } renderExplorer(); }
function exNext(w) {
  if (!EX.on) return;
  const g = EX.g, st = exStore(g), c = st.cfg;
  const job = EX.vq.find(j => !EX.verifying.has(j.id));
  if (job) { EX.verifying.add(job.id); EX.vq = EX.vq.filter(j => j !== job); w.postMessage({ type: 'verify', id: job.id, job: { game: g, base: JSON.parse(JSON.stringify(S.params[g])), cfg: job.cfg, target: job.target, R: c.R, h0: job.h, seed0: (st.seedNext++ * 7) >>> 0 } }); return; }
  w.postMessage({ type: 'explore', job: { game: g, base: JSON.parse(JSON.stringify(S.params[g])), targets: EX.targets, elites: st.elites, vars: exVars(g), iters: 4, seed0: st.seedNext++, exploit: c.exploit / 100, saveMin: c.saveMin } });
}
function exOnMsg(w, d) {
  const g = EX.g; if (!g) return;
  const st = exStore(g), k = exK(g);
  if (d.type === 'explore') {
    const r = d.res; st.sims += r.sims; st.superN += r.superHits.n; st.superOk += r.superHits.ok;
    r.byHits.forEach((c, i) => { st.byHits[i] = (st.byHits[i] || 0) + c; });
    st.byOrigin = st.byOrigin || { explorar: [0, 0], refinar: [0, 0] }; for (const o of ['explorar', 'refinar']) { st.byOrigin[o][0] += r.byOrigin[o][0]; st.byOrigin[o][1] += r.byOrigin[o][1]; }
    for (const [id, a] of Object.entries(r.perTarget)) { const p = st.perTarget[id] = st.perTarget[id] || [0, 0, 0]; p[0] += a[0]; p[1] += a[1]; p[2] = Math.max(p[2], a[2]); }
    for (const row of r.rows) {
      const tgt = EX.targets.find(t => t.id === row.targetId); row.ctx = tgt ? tgt.ctx : null;
      exRows(g).unshift(row);
      const el = st.elites[row.targetId] = st.elites[row.targetId] || [];
      el.push({ cfg: row.cfg, h: row.h, sup: row.sup }); el.sort((a, b) => b.h - a.h || (b.sup ? 1 : 0) - (a.sup ? 1 : 0)); el.length = Math.min(el.length, 5);
      if (row.h >= exVerifyMin(g)) EX.vq.push({ id: row.id, cfg: row.cfg, target: tgt, h: row.h });
      if (row.h >= exNotifyMin(g)) exNotify(g, row);
    }
    const L = exRows(g); if (L.length > 30000) { L.sort((a, b) => b.h - a.h || b.at.localeCompare(a.at)); L.length = 30000; }
  }
  if (d.type === 'verify') {
    EX.verifying.delete(d.id);
    const row = exRows(g).find(x => x.id === d.id);
    if (row) { row.verif = d.res; if (d.res.p < 0.05) exNotify(g, row, true); }
  }
  exSave(g); if (currentView === 'explorador' && Date.now() - EX.lastUI > 1500) { EX.lastUI = Date.now(); renderExplorer(); }
  exNext(w);
}
function exNotify(g, row, verified) {
  const k = exK(g), title = verified ? `Configuración que se repite: ${GAMES[g].name} sorteo ${row.sorteo}` : row.h === k ? `¡${k}/${k} en ${GAMES[g].name}! Sorteo ${row.sorteo} (${row.fecha})` : `${row.h}/${k} en ${GAMES[g].name}, sorteo ${row.sorteo} (${row.fecha})`;
  const c = row.ctx || {};
  const body = verified ? `Acertó en promedio ${dec(row.verif.media, 2)} con ${row.verif.R} semillas nuevas (azar ${dec(row.verif.azar, 2)}, p ${fmtP(row.verif.p)}). Revísala en Bucle de situaciones.` : `Semilla ${row.seed}. ${exCfgText(row.cfg)}. Día: ${c.tempC != null ? dec(c.tempC, 1) + ' °C, ' : ''}${c.presKPa ? dec(c.presKPa, 2) + ' kPa, ' : ''}luna ${c.fase || ''} a ${dec(c.moonElev, 0)}°.`;
  toast(`<b>${esc(title)}</b><br>${esc(body)}`, 9000);
  if (S.settings.desktopNotify !== false) window.api.notify(title, body, 'explorador').catch(() => { });
  S.notifs.unshift({ id: row.id, g, juego: GAMES[g].name, at: new Date().toISOString(), aciertos: row.h, de: k, super: !!row.sup, sorteo: row.sorteo, fecha: row.fecha, seed: row.seed, params: exCfgText(row.cfg), origen: verified ? 'verificación' : 'bucle' });
  if (S.notifs.length > 500) S.notifs.length = 500; window.api.store.set('notificaciones', S.notifs);
}
function exCfgText(cfg) { return Object.entries(cfg || {}).map(([k, v]) => { const d = EXPLORE_VARS.find(x => x.k === k); return d ? `${d.label.toLowerCase()} ${dec(v * d.sc, d.sc === 1 && v < 1 ? 2 : 1)}${d.unit ? ' ' + d.unit : ''}` : ''; }).filter(Boolean).join(', '); }
function exVerdict(v) { if (!v) return '<span class="hint">sin verificar</span>'; return v.p < 0.05 ? `<span class="warn">se repite (p ${fmtP(v.p)})</span>` : `<span class="hint">no se repite: azar</span>`; }

let exFilter = { min: 4, verif: 'todas', q: '', orden: 'aciertos' };
function renderExplorer() {
  const g = S.game, gm = GAMES[g], st = exStore(g), c = st.cfg, k = exK(g), n = gm.stages[0].balls.length, vars = exVars(g);
  const running = EX.on && EX.g === g, targets = exTargets(g), pmf = chanceByHits(g);
  const elapsed = (st.timeMs + (running ? Date.now() - EX.t0 : 0)) / 1000, rate = running ? (st.sims - EX.sims0) / Math.max(1, (Date.now() - EX.t0) / 60000) : (elapsed > 0 ? st.sims / (elapsed / 60) : 0);
  const fmtT = (min) => !isFinite(min) ? '—' : min < 60 ? `${Math.round(min)} min` : min < 1440 * 2 ? `${dec(min / 60, 1)} h` : min < 1440 * 365 ? `${Math.round(min / 1440)} días` : `${dec(min / 525600, 1)} años`;
  let h = `<div class="page-head"><h1>Bucle de situaciones · ${gm.name}</h1><p class="lead">La app toma cada sorteo real con el ambiente de ese día (temperatura, presión, posición de la Luna y el Sol a la hora del sorteo) y prueba configuraciones de la máquina: explora al azar dentro de rangos realistas y refina alrededor de las que más acertaron. Guarda cada situación con sus condiciones exactas. Cuando una llega alto, la <b>verifica</b> con ${c.R} semillas nuevas: si de verdad reprodujera la máquina real, seguiría acertando más que el azar.</p></div>`;
  h += `<div class="row"><button class="${running ? '' : 'primary'}" id="exGo" style="font-size:15px;padding:10px 22px">${running ? '■ Detener bucle' : '▶ Iniciar bucle'}</button><span class="hint">${running ? `En marcha con ${EX.workers.length} proceso${EX.workers.length === 1 ? '' : 's'} en paralelo · ${targets.length} días reales · ${Math.round(rate)} simulaciones por minuto` : `Detenido · ${targets.length} días reales seleccionados · usará ${Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))} procesos en paralelo`}</span></div>`;
  // configuración
  h += `<div class="split"><div class="card"><h3>Días a reproducir</h3><div class="row"><select id="exDays" ${running ? 'disabled' : ''}><option value="todos" ${c.days === 'todos' ? 'selected' : ''}>Todos los sorteos del histórico</option><option value="rango" ${c.days === 'rango' ? 'selected' : ''}>Un rango de fechas</option><option value="sorteos" ${c.days === 'sorteos' ? 'selected' : ''}>Sorteos específicos</option></select>
    ${c.days === 'rango' ? `<label>desde <input type="text" id="exDesde" value="${esc(c.desde)}" placeholder="2026-01-01" style="width:110px"></label><label>hasta <input type="text" id="exHasta" value="${esc(c.hasta)}" placeholder="2026-10-19" style="width:110px"></label>` : ''}
    ${c.days === 'sorteos' ? `<input type="text" id="exSorteo" value="${esc(c.sorteo)}" placeholder="ej. 228, 227, 226" style="width:200px">` : ''}</div>
    <p class="hint">Se fijan por día: temperatura y presión (clima real si lo trajiste en Histórico; si no, los valores aproximados del Excel), y Luna (elevación, azimut, distancia) y Sol calculados para la hora del sorteo (${DRAW_TIME[g]}, hora de Bogotá).</p>
    <h3 style="margin-top:12px">Opciones del bucle</h3><div class="form" style="grid-template-columns:230px 1fr">
    <span>Refinar alrededor de las mejores</span><label><input type="number" id="exExploit" min="0" max="95" value="${c.exploit}"> % de las simulaciones</label>
    <span>Guardar situaciones desde</span><label><input type="number" id="exSaveMin" min="1" max="${k}" value="${c.saveMin}"> aciertos de ${k}</label>
    <span>Verificar desde</span><label><input type="number" id="exVerMin" min="2" max="${k}" value="${exVerifyMin(g)}"> aciertos, con <input type="number" id="exR" min="10" max="200" value="${c.R}"> semillas nuevas</label>
    <span>Avisar desde</span><label><input type="number" id="exNotMin" min="2" max="${k}" value="${exNotifyMin(g)}"> aciertos</label></div></div>
    <div class="card"><h3>Variables que el bucle cambia (rango realista)</h3><div class="tablewrap" style="max-height:330px"><table class="grid"><tr><th></th><th>Variable</th><th>Mínimo</th><th>Máximo</th></tr>${vars.map((v, i) => `<tr><td><input type="checkbox" data-xv="${i}" ${v.on ? 'checked' : ''} ${running ? 'disabled' : ''}></td><td>${v.label}${v.unit ? ` <span class="hint">(${v.unit})</span>` : ''}${v.geom ? ' <span class="hint">· cámara</span>' : ''}</td><td><input type="number" data-xmin="${i}" step="any" value="${+(v.min * v.sc).toFixed(3)}" style="width:80px" ${running ? 'disabled' : ''}></td><td><input type="number" data-xmax="${i}" step="any" value="${+(v.max * v.sc).toFixed(3)}" style="width:80px" ${running ? 'disabled' : ''}></td></tr>`).join('')}</table></div></div></div>`;
  // progreso frente al azar
  const sims = st.sims, sup = gm.stages[1];
  h += `<div class="card"><h2>Avance frente al azar · ${sims.toLocaleString('es-CO')} sorteos simulados en ${fmtT(elapsed / 60)}</h2><p class="hint">Cada simulación se compara con el sorteo real de su día. «Esperadas por azar» es lo que daría elegir ${k} balotas al azar: si el bucle de verdad se acercara a la realidad, las observadas superarían a las esperadas en los niveles altos.</p>
  <div class="tablewrap"><table class="grid"><tr><th>Aciertos (contra el sorteo de su día)</th><th>Observadas</th><th>Esperadas por azar</th><th>Probabilidad por simulación</th><th>Tiempo esperado para la primera, al ritmo actual</th></tr>${[...Array(k + 1).keys()].reverse().map(i => { const ob = st.byHits[i] || 0, ex = sims * pmf[i]; return `<tr><td><b>${i} de ${k}</b></td><td class="n">${ob.toLocaleString('es-CO')}</td><td class="n">${ex < 10 ? dec(ex, 2) : Math.round(ex).toLocaleString('es-CO')}</td><td class="n">1 en ${Math.round(1 / pmf[i]).toLocaleString('es-CO')}</td><td class="n">${rate > 0 ? fmtT(1 / pmf[i] / rate) : '—'}</td></tr>`; }).join('')}</table></div>
  ${st.byOrigin && st.byOrigin.refinar[0] ? (() => { const e = st.byOrigin.explorar, f2 = st.byOrigin.refinar, me = e[1] / Math.max(1, e[0]), mf = f2[1] / Math.max(1, f2[0]), sdh = Math.sqrt(k * (k / n) * ((n - k) / n) * ((n - k) / (n - 1))), z = (mf - me) / (sdh * Math.sqrt(1 / Math.max(1, e[0]) + 1 / Math.max(1, f2[0]))); return `<p><b>¿Refinar acerca más que explorar?</b> Aciertos medios al refinar alrededor de las mejores: ${dec(mf, 3)} (${f2[0]} simulaciones) · explorando al azar: ${dec(me, 3)} (${e[0]}) · azar ${dec(k * k / n, 3)} · ${Math.abs(z) < 2 ? '<span class="good">sin diferencia: los ajustes progresivos no acercan al resultado real</span>' : z > 0 ? '<span class="warn">refinar acierta más (p ' + fmtP(ST.normP(z) / 2) + ')</span>' : '<span class="hint">refinar acierta menos</span>'}</p>`; })() : ''}
  ${(() => { const A = ajusteAlAzar(st.byHits, n, k); if (!A || A.N < 200) return ''; return `<p><b>Prueba formal:</b> χ² ${dec(A.chi, 2)} con ${A.gl} gl, p ${fmtP(A.p)} · aciertos medios ${dec(A.media, 4)} frente a ${dec(A.azar, 4)} del azar (z ${dec(A.z, 2)}). ${A.p > 0.01 && Math.abs(A.z) < 3 ? '<span class="good">La distribución de aciertos es la del azar.</span>' : '<span class="warn">Se aparta del azar: revisar.</span>'}</p>
  <p class="hint">Por qué pasa: las variables del bucle (soplador, giro, geometría, tiempos, masa media…) afectan a todas las balotas por igual, y el orden de carga y las diferencias de masa cambian al azar en cada simulación. Por simetría, ninguna configuración puede favorecer balotas concretas, así que el bucle no puede superar al azar. Solo una diferencia física fija de balotas concretas (una más pesada, por ejemplo) rompería la simetría, y el histórico real no muestra ninguna.</p>`; })()}
  ${sup && st.superN ? `<p class="hint">Superbalota: ${st.superOk} aciertos en ${st.superN} (azar ${dec(st.superN / 16, 1)}). Para acertar ${k} + Superbalota de un día específico: 1 en ${(1 / pmf[k] * 16).toLocaleString('es-CO')}.</p>` : ''}</div>`;
  // mejores por día y por condición
  const tById = Object.fromEntries(targets.map(t => [t.id, t]));
  const days = Object.entries(st.perTarget).filter(([id]) => tById[id]).map(([id, a]) => ({ t: tById[id], sims: a[0], media: a[1] / a[0], best: a[2] })).sort((a, b) => b.best - a.best || b.media - a.media).slice(0, 12);
  const mu = k * k / n;
  const group = (label, fn) => { const G2 = {}; for (const [id, a] of Object.entries(st.perTarget)) { const t = tById[id]; if (!t) continue; const key = fn(t); if (key == null) continue; const x = G2[key] = G2[key] || [0, 0]; x[0] += a[0]; x[1] += a[1]; } return Object.entries(G2).map(([key, x]) => ({ label, key, sims: x[0], media: x[1] / x[0] })); };
  const temps = targets.map(t => t.ctx.tempC).filter(v => v != null).sort((a, b) => a - b), q1 = temps[Math.floor(temps.length / 3)], q2 = temps[Math.floor(2 * temps.length / 3)];
  const conds = [...group('Fase de la Luna', t => t.ctx.fase), ...group('Luna sobre el horizonte', t => t.ctx.moonElev == null ? null : t.ctx.moonElev > 0 ? 'sí' : 'no'), ...group('Temperatura', t => t.ctx.tempC == null ? null : t.ctx.tempC < q1 ? 'fría' : t.ctx.tempC < q2 ? 'templada' : 'cálida')];
  const sdh = Math.sqrt(k * (k / n) * ((n - k) / n) * ((n - k) / (n - 1)));
  h += `<div class="split"><div class="card"><h3>Mejores resultados por día</h3>${days.length ? `<div class="tablewrap"><table class="grid"><tr><th>Sorteo</th><th>Real</th><th>Mejor</th><th>Simulaciones</th><th>Condiciones del día</th></tr>${days.map(d => `<tr><td class="mono">${d.t.sorteo}<div class="hint">${d.t.fecha || ''}</div></td><td>${drawHTML(g, d.t.stages)}</td><td class="n"><b>${d.best}/${k}</b></td><td class="n">${d.sims}</td><td class="hint">${d.t.ctx.tempC != null ? dec(d.t.ctx.tempC, 1) + ' °C · ' : ''}${d.t.ctx.presKPa ? dec(d.t.ctx.presKPa, 2) + ' kPa · ' : ''}luna ${esc(d.t.ctx.fase || '')} ${dec(d.t.ctx.moonElev, 0)}°</td></tr>`).join('')}</table></div>` : '<p class="hint">Aún no hay simulaciones.</p>'}</div>
  <div class="card"><h3>¿Alguna condición del día da más aciertos?</h3>${conds.length ? `<div class="tablewrap"><table class="grid"><tr><th>Condición</th><th>Grupo</th><th>Simulaciones</th><th>Aciertos medios</th><th>Azar</th><th>p</th></tr>${conds.map(x => { const z = (x.media - mu) / (sdh / Math.sqrt(x.sims)), p = ST.normP(z); return `<tr><td>${x.label}</td><td>${esc(x.key)}</td><td class="n">${x.sims}</td><td class="n">${dec(x.media, 3)}</td><td class="n">${dec(mu, 3)}</td><td class="n ${p < 0.05 / conds.length ? 'warn' : ''}">${fmtP(p)}</td></tr>`; }).join('')}</table></div><p class="hint">Con ${conds.length} grupos, solo cuenta un p menor que ${dec(0.05 / conds.length, 4)} (corrección de Bonferroni).</p>` : '<p class="hint">Aparece cuando haya simulaciones.</p>'}</div></div>`;
  // situaciones guardadas
  let L = exRows(g).filter(r => r.h >= exFilter.min);
  if (exFilter.verif === 'verificadas') L = L.filter(r => r.verif);
  if (exFilter.verif === 'repite') L = L.filter(r => r.verif && r.verif.p < 0.05);
  if (exFilter.verif === 'pendientes') L = L.filter(r => !r.verif && r.h >= exVerifyMin(g));
  if (exFilter.verif === 'erradas') L = L.filter(r => r.objetivoErrado);
  if (exFilter.q) { const q = exFilter.q.toLowerCase(); L = L.filter(r => String(r.sorteo).includes(q) || (r.fecha || '').includes(q) || ((r.ctx && r.ctx.fase) || '').includes(q)); }
  if (exFilter.orden === 'fidedigna') L.sort((a, b) => (a.verif ? a.verif.p : 2) - (b.verif ? b.verif.p : 2) || b.h - a.h);
  else if (exFilter.orden === 'fecha') L.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  else if (exFilter.orden === 'reciente') L.sort((a, b) => b.at.localeCompare(a.at));
  else L.sort((a, b) => b.h - a.h || (b.sup ? 1 : 0) - (a.sup ? 1 : 0) || b.at.localeCompare(a.at));
  const all = exRows(g), cnt = (x) => all.filter(r => r.h >= x).length;
  h += `<div class="card"><h2>Situaciones guardadas · ${all.length.toLocaleString('es-CO')}</h2><p class="hint">${[...Array(k - 2).keys()].map(i => k - i).map(x => `${x}/${k}: ${cnt(x) - (x < k ? cnt(x + 1) : 0)}`).join(' · ')}${all.some(r => r.objetivoErrado) ? ` · <span class="warn">${all.filter(r => r.objetivoErrado).length} se compararon con un sorteo mal registrado</span>` : ''} · ${all.filter(r => r.verif).length} verificadas · ${all.filter(r => r.verif && r.verif.p < 0.05).length} que se repiten · ${EX.vq.length + EX.verifying.size} en cola de verificación</p>
  <div class="toolbar flat"><label>Aciertos desde <select id="exfMin">${[...Array(k).keys()].map(i => i + 1).map(x => `<option value="${x}" ${x === exFilter.min ? 'selected' : ''}>${x} de ${k}</option>`).join('')}</select></label>
    <label>Verificación <select id="exfVer"><option value="todas">Todas</option><option value="verificadas" ${exFilter.verif === 'verificadas' ? 'selected' : ''}>Verificadas</option><option value="repite" ${exFilter.verif === 'repite' ? 'selected' : ''}>Solo las que se repiten</option><option value="pendientes" ${exFilter.verif === 'pendientes' ? 'selected' : ''}>Pendientes</option><option value="erradas" ${exFilter.verif === 'erradas' ? 'selected' : ''}>Comparadas con un sorteo mal registrado</option></select></label>
    <label>Ordenar <select id="exfOrd"><option value="aciertos">Más aciertos</option><option value="fidedigna" ${exFilter.orden === 'fidedigna' ? 'selected' : ''}>Más fidedignas (verificación)</option><option value="fecha" ${exFilter.orden === 'fecha' ? 'selected' : ''}>Fecha del sorteo</option><option value="reciente" ${exFilter.orden === 'reciente' ? 'selected' : ''}>Más recientes</option></select></label>
    <input type="text" id="exfQ" placeholder="sorteo, fecha o fase lunar" value="${esc(exFilter.q)}" style="width:190px">
    <button class="primary" id="exXls">Exportar reporte a Excel</button><button id="exReset">Reiniciar estadísticas</button></div>
  ${L.length ? `<div class="tablewrap" style="max-height:560px"><table class="grid"><tr><th>Sorteo real</th><th>Simulado</th><th>Aciertos</th><th>Configuración de la máquina</th><th>Condiciones del día</th><th>Verificación (${c.R} semillas nuevas)</th><th></th></tr>${L.slice(0, 300).map(r => { const cx = r.ctx || {}; return `<tr><td class="mono">${r.sorteo} · ${r.fecha || ''}<div>${drawHTML(g, r.real)}</div></td><td>${drawHTML(g, r.sim)}<div class="hint">semilla ${r.seed} · ${r.origen}</div></td><td class="n"><b>${r.h}/${k}</b>${r.sup ? ' + SB' : ''}${r.objetivoErrado ? `<div class="warn" title="El sorteo con que se comparó estaba mal registrado en el histórico anterior">con el oficial: ${r.hOficial}/${k}</div>` : ''}</td><td class="hint" style="max-width:280px">${esc(exCfgText(r.cfg))}</td><td class="hint" style="max-width:200px">${cx.tempC != null ? dec(cx.tempC, 1) + ' °C · ' : ''}${cx.presKPa ? dec(cx.presKPa, 2) + ' kPa · ' : ''}luna ${esc(cx.fase || '')}, ${dec(cx.moonElev, 0)}° elev, az ${dec(cx.moonAz, 0)}°, ${cx.moonDistKm ? Math.round(cx.moonDistKm / 1000) + ' mil km' : ''} · sol ${dec(cx.sunElev, 0)}°</td><td>${r.verif ? `media ${dec(r.verif.media, 2)} vs azar ${dec(r.verif.azar, 2)} · ${r.verif.obsGe}/${r.verif.R} con ${r.verif.nivel}+ (azar ${dec(r.verif.espGe, 2)})<div>${exVerdict(r.verif)}</div>` : exVerdict(null)}</td><td><button data-xplay="${r.id}">Reproducir</button>${r.verif ? '' : `<button data-xver="${r.id}">Verificar</button>`}</td></tr>`; }).join('')}</table></div>${L.length > 300 ? `<p class="hint">Se muestran 300 de ${L.length}; el Excel trae todas.</p>` : ''}` : '<div class="empty">Sin situaciones con ese filtro.</div>'}</div>`;
  $('exPage').innerHTML = h;
  // eventos
  $('exGo').onclick = () => (EX.on ? exStop() : exStart());
  const setC = (patch) => { Object.assign(c, patch); exSave(g, true); };
  if ($('exDays')) $('exDays').onchange = (e) => { setC({ days: e.target.value }); renderExplorer(); };
  if ($('exDesde')) $('exDesde').onchange = (e) => { setC({ desde: e.target.value.trim() }); renderExplorer(); };
  if ($('exHasta')) $('exHasta').onchange = (e) => { setC({ hasta: e.target.value.trim() }); renderExplorer(); };
  if ($('exSorteo')) $('exSorteo').onchange = (e) => { setC({ sorteo: e.target.value }); renderExplorer(); };
  $('exExploit').onchange = (e) => setC({ exploit: Math.max(0, Math.min(95, +e.target.value || 0)) });
  $('exSaveMin').onchange = (e) => setC({ saveMin: Math.max(1, +e.target.value || 3) });
  $('exVerMin').onchange = (e) => setC({ verifyMin: Math.max(2, +e.target.value || k - 1) });
  $('exR').onchange = (e) => setC({ R: Math.max(10, +e.target.value || 30) });
  $('exNotMin').onchange = (e) => setC({ notifyMin: Math.max(2, +e.target.value || k - 1) });
  document.querySelectorAll('[data-xv]').forEach(i => i.onchange = () => { vars[+i.dataset.xv].on = i.checked; exSave(g, true); });
  document.querySelectorAll('[data-xmin]').forEach(i => i.onchange = () => { const v = vars[+i.dataset.xmin]; v.min = +i.value / v.sc; exSave(g, true); });
  document.querySelectorAll('[data-xmax]').forEach(i => i.onchange = () => { const v = vars[+i.dataset.xmax]; v.max = +i.value / v.sc; exSave(g, true); });
  $('exfMin').onchange = (e) => { exFilter.min = +e.target.value; renderExplorer(); };
  $('exfVer').onchange = (e) => { exFilter.verif = e.target.value; renderExplorer(); };
  $('exfOrd').onchange = (e) => { exFilter.orden = e.target.value; renderExplorer(); };
  $('exfQ').onchange = (e) => { exFilter.q = e.target.value.trim(); renderExplorer(); };
  $('exXls').onclick = () => exExport(g);
  $('exReset').onclick = (e) => { if (!e.target.dataset.c) { e.target.dataset.c = 1; e.target.textContent = '¿Borrar estadísticas y situaciones?'; e.target.classList.add('danger'); return; } if (EX.on) exStop(); const cfg0 = c; S.ex[g] = null; exStore(g).cfg = cfg0; S.sit[g] = []; exSave(g, true); renderExplorer(); };
  document.querySelectorAll('[data-xver]').forEach(b => b.onclick = () => { const r = exRows(g).find(x => x.id === b.dataset.xver); if (!r) return; if (!EX.on) return toast('Inicia el bucle: la verificación corre en los mismos procesos.'); EX.vq.unshift({ id: r.id, cfg: r.cfg, target: (EX.targets || []).find(t => t.id === r.targetId) || { id: r.targetId, stages: r.real, ctx: r.ctx }, h: r.h }); toast('En cola de verificación.'); });
  document.querySelectorAll('[data-xplay]').forEach(b => b.onclick = () => {
    const r = exRows(g).find(x => x.id === b.dataset.xplay); if (!r) return;
    replay = { id: r.id, params: applyConfig(S.params[g], r.cfg, r.ctx, g), seed: r.seed }; renderResults.prev = []; showView('sorteo'); startDraw(r.seed);
    toast(`Reproduciendo la situación del sorteo ${r.sorteo} con su semilla, su configuración y el ambiente de ese día.`);
  });
}
async function exExport(g) {
  const gm = GAMES[g], st = exStore(g), k = exK(g), n = gm.stages[0].balls.length, pmf = chanceByHits(g), vars = exVars(g);
  const names = (si, keys) => keys.map(x => gm.stages[si].balls[x].name).join(' - ');
  const rowsS = exRows(g).slice().sort((a, b) => b.h - a.h || (a.verif ? a.verif.p : 2) - (b.verif ? b.verif.p : 2));
  const varCols = EXPLORE_VARS.map(v => `${v.label}${v.unit ? ` (${v.unit})` : ''}`);
  const sit = rowsS.map(r => { const c = r.ctx || {}; return [r.fecha || '', r.sorteo, r.real.map((s, si) => names(si, s)).join(' + '), r.sim.map((s, si) => names(si, s)).join(' + '), r.h, r.sup == null ? '' : r.sup ? 'sí' : 'no', r.origen, r.seed, ...EXPLORE_VARS.map(v => r.cfg[v.k] != null ? +(r.cfg[v.k] * v.sc).toFixed(3) : ''), c.tempC ?? '', c.presKPa ?? '', c.moonElev ?? '', c.moonAz ?? '', c.moonDistKm ?? '', c.fase || '', c.iluminacion ?? '', c.sunElev ?? '', c.sunAz ?? '', r.verif ? r.verif.R : '', r.verif ? r.verif.media : '', r.verif ? r.verif.azar : '', r.verif ? r.verif.p : '', r.verif ? r.verif.probEstimada : '', r.verif ? (r.verif.p < 0.05 ? 'se repite' : 'azar') : 'sin verificar']; });
  const tById = Object.fromEntries(exTargets(g).map(t => [t.id, t]));
  const porDia = Object.entries(st.perTarget).map(([id, a]) => { const t = tById[id]; if (!t) return null; const c = t.ctx; return [t.fecha || '', t.sorteo, t.stages.map((s, si) => names(si, s)).join(' + '), a[0], +(a[1] / a[0]).toFixed(4), +(k * k / n).toFixed(4), a[2], c.tempC ?? '', c.presKPa ?? '', c.fase || '', c.moonElev ?? '', c.moonAz ?? '', c.moonDistKm ?? '', c.sunElev ?? '']; }).filter(Boolean).sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  const azar = [...Array(k + 1).keys()].reverse().map(i => [`${i} de ${k}`, st.byHits[i] || 0, +(st.sims * pmf[i]).toFixed(3), Math.round(1 / pmf[i])]);
  const sheets = [
    { name: 'Situaciones', title: `SITUACIONES SIMULADAS · ${gm.name} · ${new Date().toLocaleString('es-CO')}`, note: `${st.sims} sorteos simulados contra el sorteo real de cada día. Columnas de máquina = configuración probada; columnas de ambiente = condiciones reales del día. "se repite" = la configuración siguió acertando más que el azar con semillas nuevas (p < 0,05).`, headers: ['Fecha', 'Sorteo', 'Resultado real', 'Resultado simulado', 'Aciertos', 'Superbalota', 'Origen', 'Semilla', ...varCols, 'Temperatura (°C)', 'Presión (kPa)', 'Luna elevación (°)', 'Luna azimut (°)', 'Luna distancia (km)', 'Fase lunar', 'Luna iluminada (fracción)', 'Sol elevación (°)', 'Sol azimut (°)', 'Verificación: semillas', 'Verificación: aciertos medios', 'Azar: aciertos medios', 'p de verificación', 'Prob. estimada de repetir', 'Lectura'], rows: sit, highlightCol: 4, highlightMin: k - 1 },
    { name: 'Resumen_por_dia', title: 'RESUMEN POR DÍA', headers: ['Fecha', 'Sorteo', 'Resultado real', 'Simulaciones', 'Aciertos medios', 'Azar', 'Mejor acierto', 'Temperatura (°C)', 'Presión (kPa)', 'Fase lunar', 'Luna elevación (°)', 'Luna azimut (°)', 'Luna distancia (km)', 'Sol elevación (°)'], rows: porDia, highlightCol: 6, highlightMin: k - 1 },
    { name: 'Azar_vs_observado', title: 'COINCIDENCIAS OBSERVADAS FRENTE AL AZAR', note: 'Si el bucle reprodujera la realidad, las observadas superarían a las esperadas en los niveles altos.', headers: ['Aciertos', 'Observadas', 'Esperadas por azar', 'Una de cada (simulaciones)'], rows: azar },
    { name: 'Variables', title: 'RANGOS USADOS POR EL BUCLE', headers: ['Variable', 'Unidad', 'Activa', 'Mínimo', 'Máximo'], rows: vars.map(v => [v.label, v.unit, v.on ? 'sí' : 'no', +(v.min * v.sc).toFixed(3), +(v.max * v.sc).toFixed(3)]) },
  ];
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const f = await window.api.excel.tables(`Situaciones_${gm.name.replace(/\s+/g, '_')}_${stamp}.xlsx`, sheets, null);
  if (f) toast(`Reporte guardado en ${esc(f)} (y una copia en la carpeta de reportes de la app).`);
}

/* ---------------- arranque ---------------- */
(async function boot() {
  await loadAll();
  $('railFoot').textContent = `v${VERSION} · física 3D`;
  registrarYCalificar().catch(e => console.warn('pre-registro', e));
  renderGames(); renderParams();
  machine = new Machine3D($('viewport'));
  window.__sorteos = { S, get sim() { return sim; } };
  startDraw(Math.floor(Math.random() * 1e9));
  requestAnimationFrame(frame);
})();
