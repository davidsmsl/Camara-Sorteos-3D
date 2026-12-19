// Calidad de datos: concilia el histórico guardado con el histórico oficial verificado (baloto.com)
// y vuelve a calificar las simulaciones guardadas contra los sorteos oficiales.
// Todo es puro (sin DOM) para poder probarlo fuera de la app.
import { GAMES } from './games.js';

// Firma del contenido de un sorteo (independiente del orden): etapa principal ordenada + superbalota
export function firma(g, d) {
  const st = d && d.stages; if (!st || !st[0]) return '';
  return st.map(s => [...s].sort((a, b) => a - b).join('.')).join('|');
}

// ¿El sorteo tiene la forma correcta? (cantidad, rango, sin repetidas)
export function sorteoValido(g, d) {
  const G = GAMES[g]; if (!G || !d || !Array.isArray(d.stages)) return false;
  return G.stages.every((st, si) => {
    const s = d.stages[si]; if (!Array.isArray(s) || s.length !== st.draw) return false;
    if (s.some(k => !Number.isInteger(k) || k < 0 || k >= st.balls.length)) return false;
    return new Set(s).size === s.length;
  });
}

// Tipo de diferencia entre lo guardado y lo oficial (para el informe de correcciones)
function tipoDiferencia(g, propio, oficial) {
  if (!oficial) return 'no existe en la fuente oficial';
  if (g === 'colorloto') {
    const nums = s => s.map(k => k % 7 + 1).sort((a, b) => a - b).join('.');
    if (nums(propio.stages[0]) === nums(oficial.stages[0])) return 'números bien, colores mal';
    return 'números y colores distintos';
  }
  const a = new Set(propio.stages[0]), h = oficial.stages[0].filter(k => a.has(k)).length;
  return `balotas distintas (${h} de ${oficial.stages[0].length} coinciden)`;
}

const nombreBalotas = (g, d) => d && d.stages ? d.stages.map((s, si) => s.map(k => GAMES[g].stages[si].balls[k].name).join(' ')).join(' + ') : '';

/**
 * Concilia el histórico guardado con el oficial.
 * - Lo oficial manda: número de sorteo, fecha y balotas.
 * - Se conserva el ambiente (temperatura/presión) guardado para la misma fecha.
 * - Se conservan sorteos propios posteriores al último oficial si son válidos (descargados después).
 * Devuelve { history, informe }.
 */
export function conciliar(g, propios, oficiales, { fuente = 'baloto.com (verificado)' } = {}) {
  const off = [...oficiales].sort((a, b) => a.sorteo - b.sorteo);
  const porNumero = new Map(off.map(d => [d.sorteo, d]));
  const porContenido = new Map(off.map(d => [`${d.fecha}#${firma(g, d)}`, d]));
  const maxOf = off.length ? off[off.length - 1] : null;
  const ambiente = new Map(); // fecha → env guardado
  const informe = { juego: g, nombre: GAMES[g].name, oficiales: off.length, guardados: propios.length, correctos: 0, numeroCorregido: [], duplicados: [], noCoinciden: [], completados: 0, posteriores: 0, desde: off[0] ? off[0].sorteo : null, hasta: maxOf ? maxOf.sorteo : null };
  const vistos = new Set(), posteriores = new Map(), reemplazados = new Set();
  for (const d of propios) {
    if (d.env && d.fecha && !ambiente.has(d.fecha)) ambiente.set(d.fecha, d.env);
    const f = firma(g, d);
    const o = porNumero.get(d.sorteo);
    let match = o && o.fecha === d.fecha && firma(g, o) === f ? o : null;
    if (!match) {
      const o2 = porContenido.get(`${d.fecha}#${f}`);
      if (o2) { match = o2; if (!vistos.has(o2.sorteo)) informe.numeroCorregido.push({ fecha: d.fecha, guardado: d.sorteo ?? null, oficial: o2.sorteo, fuente: d.fuente || '' }); }
    } else if (!vistos.has(match.sorteo)) informe.correctos++;
    if (match) { if (vistos.has(match.sorteo)) informe.duplicados.push({ sorteo: match.sorteo, fecha: d.fecha, guardadoComo: d.sorteo ?? null, fuente: d.fuente || '' }); vistos.add(match.sorteo); continue; }
    // no coincide con nada oficial: ¿es posterior a lo verificado?
    if (maxOf && sorteoValido(g, d) && ((d.sorteo && d.sorteo > maxOf.sorteo) || (!d.sorteo && d.fecha && d.fecha > maxOf.fecha))) {
      const k = d.sorteo || d.fecha; if (!posteriores.has(k)) posteriores.set(k, d); continue;
    }
    const oficialMismaFecha = off.find(x => x.fecha === d.fecha) || porNumero.get(d.sorteo) || null;
    if (oficialMismaFecha) reemplazados.add(oficialMismaFecha.sorteo);
    informe.noCoinciden.push({ sorteo: d.sorteo ?? null, fecha: d.fecha || null, fuente: d.fuente || '', guardado: nombreBalotas(g, d), oficial: oficialMismaFecha ? `${oficialMismaFecha.sorteo}: ${nombreBalotas(g, oficialMismaFecha)}` : '', tipo: tipoDiferencia(g, d, oficialMismaFecha) });
  }
  informe.completados = off.filter(o => !vistos.has(o.sorteo) && !reemplazados.has(o.sorteo)).length;
  const history = off.map(o => {
    const env = ambiente.get(o.fecha);
    const e = env ? Object.assign({}, env, env.fuente ? {} : { fuente: 'Excel (aproximado)' }) : undefined;
    return Object.assign({ id: `${g}-${o.sorteo}`, sorteo: o.sorteo, fecha: o.fecha, stages: o.stages.map(s => [...s]), fuente }, e ? { env: e } : {});
  });
  for (const d of posteriores.values()) { history.push(Object.assign({}, d)); informe.posteriores++; }
  history.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.sorteo || 0) - (b.sorteo || 0));
  informe.total = history.length;
  return { history, informe };
}

// Índice del histórico oficial por fecha (un sorteo por fecha y juego) y por número
export function indice(history) {
  const porFecha = new Map(), porNumero = new Map();
  for (const d of history) { if (d.fecha && !porFecha.has(d.fecha)) porFecha.set(d.fecha, d); if (d.sorteo) porNumero.set(d.sorteo, d); }
  return { porFecha, porNumero };
}
const aciertos = (sim, real) => { const s = new Set(real); let h = 0; for (const k of sim) if (s.has(k)) h++; return h; };

/**
 * Vuelve a calificar las situaciones del bucle contra el sorteo oficial de su fecha.
 * Marca objetivoErrado cuando el sorteo con que se comparó no era el oficial, y guarda los aciertos reales.
 */
export function recalificarSituaciones(g, rows, history) {
  const ix = indice(history); let revisadas = 0, erradas = 0, bajan = 0;
  for (const r of rows) {
    const o = (r.fecha && ix.porFecha.get(r.fecha)) || ix.porNumero.get(r.sorteo); if (!o || !r.sim || !r.real) continue;
    revisadas++;
    if (firma(g, { stages: r.real }) === firma(g, o)) { if (r.objetivoErrado) { delete r.objetivoErrado; delete r.hOficial; } continue; }
    erradas++;
    r.objetivoErrado = true; r.sorteoOficial = o.sorteo;
    r.hOficial = aciertos(r.sim[0], o.stages[0]);
    if (o.stages[1] && r.sim[1]) r.supOficial = r.sim[1][0] === o.stages[1][0];
    if (r.hOficial < r.h) bajan++;
  }
  return { revisadas, erradas, bajan };
}

// Casos del Monte Carlo: cada coincidencia apunta a un sorteo real; se recalcula con el oficial de esa fecha
export function recalificarCasos(g, cases, history) {
  const ix = indice(history); let revisados = 0, cambian = 0;
  for (const c of cases) {
    if (!c.matches || !c.stages) continue; revisados++;
    let cambio = false;
    for (const m of c.matches) {
      const o = (m.fecha && ix.porFecha.get(m.fecha)) || ix.porNumero.get(m.sorteo); if (!o) continue;
      const h = aciertos(c.stages[0], o.stages[0]);
      const sup = o.stages[1] && c.stages[1] ? c.stages[1][0] === o.stages[1][0] : m.super;
      if (h !== m.hits || m.sorteo !== o.sorteo) { m.hitsGuardado = m.hitsGuardado ?? m.hits; m.hits = h; m.sorteo = o.sorteo; m.super = sup; cambio = true; }
    }
    if (cambio) { cambian++; c.matches.sort((a, b) => b.hits - a.hits); c.bestGuardado = c.bestGuardado ?? c.best; c.best = c.matches.length ? c.matches[0].hits : 0; }
  }
  return { revisados, cambian };
}

// Avisos: se marcan los que ya no se sostienen con los datos oficiales
export function recalificarAvisos(avisos, buscar) {
  let invalidados = 0;
  for (const n of avisos) {
    const r = buscar(n); if (r == null) continue;
    if (r < n.aciertos) { n.aciertosOficiales = r; n.invalidado = true; invalidados++; }
    else { n.aciertosOficiales = r; delete n.invalidado; }
  }
  return { invalidados };
}

// Texto corto del informe de conciliación
export function resumenConciliacion(inf) {
  const partes = [];
  if (inf.numeroCorregido.length) partes.push(`${inf.numeroCorregido.length} con el número de sorteo corregido`);
  if (inf.duplicados.length) partes.push(`${inf.duplicados.length} duplicados quitados`);
  if (inf.noCoinciden.length) partes.push(`${inf.noCoinciden.length} que no coinciden con el oficial (reemplazados)`);
  if (inf.completados) partes.push(`${inf.completados} sorteos que faltaban, agregados`);
  return `${inf.nombre}: ${inf.total} sorteos verificados (${inf.desde}–${inf.hasta})${partes.length ? ' · ' + partes.join(' · ') : ' · sin diferencias'}.`;
}
