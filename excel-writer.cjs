// Escribe el histórico en el mismo formato de los libros del usuario (mismas hojas, columnas y fórmula de densidad),
// con las celdas de ColorLoto pintadas del color real y una hoja con el informe de tendencias.
const ExcelJS = require('exceljs');
const path = require('path');

const COLORS = [
  { name: 'Amarillo', fill: 'FFF3C316', font: 'FF1B1B1B' }, { name: 'Azul', fill: 'FF1E5BD0', font: 'FFFFFFFF' },
  { name: 'Rojo', fill: 'FFD4262F', font: 'FFFFFFFF' }, { name: 'Verde', fill: 'FF1C9A4A', font: 'FFFFFFFF' },
  { name: 'Blanco', fill: 'FFF2F2EE', font: 'FF1B1B1B' }, { name: 'Negro', fill: 'FF1A1A1F', font: 'FFFFFFFF' },
];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15213A' } }, alignment: { wrapText: true, vertical: 'middle', horizontal: 'center' } };

const dateOf = (iso) => { if (!iso) return null; const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const dow = (iso) => (iso ? new Date(iso + 'T12:00:00Z').getUTCDay() : null);
const dens = (e) => (e && e.presKPa && e.tempC != null ? Math.round(e.presKPa * 1000 / (287.058 * (e.tempC + 273.15)) * 1e4) / 1e4 : null);
const pad = (n) => String(n).padStart(2, '0');

function styleHeader(row) { row.eachCell(c => { c.font = HEAD.font; c.fill = HEAD.fill; c.alignment = HEAD.alignment; }); row.height = 32; }
function titled(ws, title, sub, headers, widths) {
  ws.addRow([title]).font = { bold: true, size: 14 };
  ws.addRow([sub]).font = { italic: true, color: { argb: 'FF5B6782' } };
  styleHeader(ws.addRow(headers));
  ws.views = [{ state: 'frozen', ySplit: 3 }];
  if (widths) widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
}
// fórmula de densidad igual a la del libro original: =ROUND((presión*1000)/(287.058*(temp+273.15)), 4)
function densityFormula(ws, row, cTemp, cDens, cPres, e) {
  const r = row.number, T = ws.getColumn(cTemp).letter, P = ws.getColumn(cPres).letter;
  if (e && e.presKPa && e.tempC != null) row.getCell(cDens).value = { formula: `ROUND((${P}${r}*1000)/(287.058*(${T}${r}+273.15)), 4)`, result: dens(e) };
}
function dateCell(row, col) { const c = row.getCell(col); if (c.value instanceof Date) c.numFmt = 'yyyy-mm-dd'; }

function reportSheet(wb, rep, juegosIds) {
  const ws = wb.addWorksheet('Informe_Tendencias');
  ws.addRow([`INFORME DE TENDENCIAS · actualizado ${rep.fecha} · ${rep.total} sorteos`]).font = { bold: true, size: 14 };
  ws.addRow([rep.alertas.length ? `Alertas: ${rep.alertas.join(' | ')}` : 'Ninguna prueba se aparta del azar después de corregir por el número de pruebas (Bonferroni). No hay tendencia aprovechable.']).font = { italic: true };
  ws.addRow([]);
  styleHeader(ws.addRow(['Juego', 'Prueba', 'Observado', 'Esperado', 'p', 'p corregida', 'Alerta', 'Nota']));
  for (const j of rep.juegos.filter(j => juegosIds.includes(j.id))) for (const t of j.tests) {
    const r = ws.addRow([j.juego, t.prueba, t.observado, t.esperado, +t.p.toFixed(4), +t.pBonf.toFixed(4), t.alerta ? 'SÍ' : 'no', t.nota || '']);
    if (t.alerta) r.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8A046' } };
  }
  [16, 46, 40, 12, 10, 12, 8, 46].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: 'frozen', ySplit: 4 }];
}

async function writeColorlotoMiloto(history, rep, file, extras = {}) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Cámara de Sorteos 3D';
  const cl = [...(history.colorloto || [])].sort((a, b) => (b.sorteo || 0) - (a.sorteo || 0));
  const ml = [...(history.miloto || [])].sort((a, b) => (b.sorteo || 0) - (a.sorteo || 0));
  const res = wb.addWorksheet('Resumen_y_Diccionario_IA');
  res.addRow(['HISTÓRICO COLORLOTO Y MILOTO COLOMBIA - FORMATO VISUAL Y DATASET PARA IA']).font = { bold: true, size: 14 };
  res.addRow([`Generado por Cámara de Sorteos 3D el ${rep.fecha}. Celdas de ColorLoto pintadas por color de balota, hojas normalizadas (snake_case) y variables físicas por sorteo.`]);
  res.addRow([]);
  styleHeader(res.addRow(['Nombre de la Hoja', 'Sorteo', 'Tipo de Estructura', 'Registros', 'Primer sorteo', 'Último sorteo', 'Faltantes en el rango']));
  const span = (a) => (a.length ? [a[a.length - 1].sorteo, a[0].sorteo, a[0].sorteo - a[a.length - 1].sorteo + 1 - a.length] : ['', '', '']);
  res.addRow(['ColorLoto_Visual_Colores', 'ColorLoto', 'Visual con celdas pintadas según color ganador', cl.length, ...span(cl)]);
  res.addRow(['ColorLoto_Dataset_IA', 'ColorLoto', 'Tabla plana (snake_case + conteos por color) para IA/ML', cl.length, ...span(cl)]);
  res.addRow(['MiLoto_Historico', 'MiLoto', 'Histórico con variables físicas', ml.length, ...span(ml)]);
  res.addRow(['MiLoto_Dataset_IA', 'MiLoto', 'Tabla plana (snake_case) para IA/ML', ml.length, ...span(ml)]);
  res.addRow(['Informe_Tendencias', 'Todos', 'Pruebas estadísticas actualizadas', '', '', '', '']);
  [28, 12, 52, 12, 14, 14, 20].forEach((w, i) => { res.getColumn(i + 1).width = w; });

  const vis = wb.addWorksheet('ColorLoto_Visual_Colores');
  titled(vis, 'HISTÓRICO COLORLOTO COLOMBIA - CELDAS CON COLOR DE FONDO SEGÚN RESULTADO + FÍSICA DEL DÍA', 'Cada celda de Balota (1 a 6) tiene el color de fondo real y en la misma fila: Día, Densidad del aire (kg/m³), Presión (kPa) y Gravedad (m/s²)',
    ['N° Sorteo', 'Fecha', 'Día del Sorteo', 'Balota 1\n(N° + Color)', 'Balota 2\n(N° + Color)', 'Balota 3\n(N° + Color)', 'Balota 4\n(N° + Color)', 'Balota 5\n(N° + Color)', 'Balota 6\n(N° + Color)', 'Orden Numérico', 'Suma Números', 'Acumulado\n(Millones COP)', 'Temp. a la hora del sorteo (°C)', 'Densidad del aire\n(kg/m³)', 'Presión\n(kPa)', 'Gravedad local\n(m/s²)'],
    [10, 12, 12, 13, 13, 13, 13, 13, 13, 22, 10, 13, 12, 13, 10, 12]);
  const ds = wb.addWorksheet('ColorLoto_Dataset_IA');
  const dsh = ['sorteo_id', 'fecha_iso', 'anio', 'mes', 'dia_mes', 'dia_semana_num', 'dia_semana']; for (let i = 1; i <= 6; i++) dsh.push('n' + i, 'color_' + i, 'color_id_' + i);
  dsh.push('suma_numeros', 'promedio_numeros', 'cnt_amarillo', 'cnt_azul', 'cnt_rojo', 'cnt_verde', 'cnt_blanco', 'cnt_negro', 'acumulado_millones_cop', 'temp_nocturna_c', 'densidad_aire_kg_m3', 'presion_kpa', 'gravedad_local_m_s2');
  styleHeader(ds.addRow(dsh)); ds.views = [{ state: 'frozen', ySplit: 1 }];
  for (const d of cl) {
    const keys = d.stages[0], balls = keys.map(k => ({ n: k % 7 + 1, c: Math.floor(k / 7) })), e = d.env || {}, wd = dow(d.fecha);
    const sum = balls.reduce((a, b) => a + b.n, 0);
    const r = vis.addRow([d.sorteo, dateOf(d.fecha), wd !== null ? DIAS[wd] : '', ...balls.map(b => `${b.n} ${COLORS[b.c].name}`), [...balls].map(b => b.n).sort((a, b) => a - b).join(' - '), sum, null, e.tempC ?? null, null, e.presKPa ?? null, e.g ?? null]);
    dateCell(r, 2); densityFormula(vis, r, 13, 14, 15, d.env);
    balls.forEach((b, i) => { const c = r.getCell(4 + i); c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS[b.c].fill } }; c.font = { bold: true, color: { argb: COLORS[b.c].font } }; c.alignment = { horizontal: 'center' }; });
    const cnt = [0, 0, 0, 0, 0, 0]; balls.forEach(b => cnt[b.c]++);
    const row = [d.sorteo, d.fecha, d.fecha ? +d.fecha.slice(0, 4) : null, d.fecha ? +d.fecha.slice(5, 7) : null, d.fecha ? +d.fecha.slice(8, 10) : null, wd === null ? null : (wd === 0 ? 7 : wd), wd !== null ? DIAS[wd] : null];
    balls.forEach(b => row.push(b.n, COLORS[b.c].name, b.c + 1));
    row.push(sum, +(sum / 6).toFixed(2), ...cnt, null, e.tempC ?? null, dens(e), e.presKPa ?? null, e.g ?? null);
    ds.addRow(row);
  }
  const mh = wb.addWorksheet('MiLoto_Historico');
  titled(mh, 'HISTÓRICO MILOTO COLOMBIA + VARIABLES FÍSICAS Y ATMOSFÉRICAS POR SORTEO', 'Resultados de las 5 balotas (1 al 39) con Día, Densidad del aire (kg/m³), Presión (kPa) y Gravedad local (m/s²)',
    ['N° Sorteo', 'Año', 'Fecha', 'Día del Sorteo', 'M1', 'M2', 'M3', 'M4', 'M5', 'Combinación Oficial', 'Suma Balotas', 'Acumulado\n(Millones COP)', 'Temp. a la hora del sorteo (°C)', 'Densidad del aire\n(kg/m³)', 'Presión\n(kPa)', 'Gravedad local\n(m/s²)'],
    [10, 7, 12, 12, 6, 6, 6, 6, 6, 22, 10, 13, 12, 13, 10, 12]);
  const md = wb.addWorksheet('MiLoto_Dataset_IA');
  styleHeader(md.addRow(['sorteo_id', 'fecha_iso', 'anio', 'mes', 'dia_mes', 'dia_semana_num', 'dia_semana', 'm1', 'm2', 'm3', 'm4', 'm5', 'suma_balotas', 'promedio_balotas', 'rango_max_min', 'cnt_pares', 'cnt_impares', 'acumulado_millones_cop', 'temp_nocturna_c', 'densidad_aire_kg_m3', 'presion_kpa', 'gravedad_local_m_s2']));
  md.views = [{ state: 'frozen', ySplit: 1 }];
  for (const d of ml) {
    const ns = d.stages[0].map(k => k + 1).sort((a, b) => a - b), e = d.env || {}, wd = dow(d.fecha), sum = ns.reduce((a, b) => a + b, 0);
    const r = mh.addRow([d.sorteo, d.fecha ? +d.fecha.slice(0, 4) : null, dateOf(d.fecha), wd !== null ? DIAS[wd] : '', ...ns, ns.map(pad).join(' - '), sum, null, e.tempC ?? null, null, e.presKPa ?? null, e.g ?? null]);
    dateCell(r, 3); densityFormula(mh, r, 13, 14, 15, d.env);
    const pares = ns.filter(x => x % 2 === 0).length;
    md.addRow([d.sorteo, d.fecha, d.fecha ? +d.fecha.slice(0, 4) : null, d.fecha ? +d.fecha.slice(5, 7) : null, d.fecha ? +d.fecha.slice(8, 10) : null, wd === null ? null : (wd === 0 ? 7 : wd), wd !== null ? DIAS[wd] : null, ...ns, sum, +(sum / 5).toFixed(2), ns[4] - ns[0], pares, 5 - pares, null, e.tempC ?? null, dens(e), e.presKPa ?? null, e.g ?? null]);
  }
  reportSheet(wb, rep, ['colorloto', 'miloto']);
  extraSheets(wb, extras, ['ColorLoto', 'MiLoto']);
  await wb.xlsx.writeFile(file); return file;
}

async function writeBaloto(history, rep, file, extras = {}) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Cámara de Sorteos 3D';
  const B = [...(history.baloto || [])].sort((a, b) => (b.sorteo || 0) - (a.sorteo || 0));
  const R = [...(history.revancha || [])].sort((a, b) => (b.sorteo || 0) - (a.sorteo || 0));
  const res = wb.addWorksheet('Resumen_y_Fisica');
  res.addRow(['HISTÓRICO BALOTO Y REVANCHA COLOMBIA - PARÁMETROS FÍSICOS Y ATMOSFÉRICOS']).font = { bold: true, size: 14 };
  res.addRow([`Generado por Cámara de Sorteos 3D el ${rep.fecha}. Separado por modalidad y por año.`]);
  res.addRow([]);
  styleHeader(res.addRow(['Hoja / Categoría', 'Alcance', 'Cantidad de Sorteos', 'Días de Sorteo', 'Densidad Aire Media (kg/m³)', 'Presión Media (kPa)', 'Gravedad Local (m/s²)', 'Ubicación del Sorteo']));
  const mean = (a, f) => { const v = a.map(f).filter(x => x != null); return v.length ? +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(4) : null; };
  for (const [name, a] of [['Baloto_Tradicional', B], ['Baloto_Revancha', R]]) res.addRow([name, a.length ? `${a[a.length - 1].sorteo}–${a[0].sorteo}` : '', a.length, 'Lunes, Miércoles y Sábado', mean(a, d => dens(d.env)), mean(a, d => d.env && d.env.presKPa), mean(a, d => d.env && d.env.g), 'Bogotá D.C. (2.600 m s.n.m.)']);
  [22, 16, 18, 24, 22, 18, 18, 28].forEach((w, i) => { res.getColumn(i + 1).width = w; });
  const sheetFor = (title, list, P) => {
    const ws = wb.addWorksheet(title);
    titled(ws, `HISTÓRICO SORTEO ${title === 'Baloto_Tradicional' ? 'BALOTO TRADICIONAL' : 'BALOTO REVANCHA'} + VARIABLES FÍSICAS`, 'Todos los sorteos con Día, Densidad del aire (kg/m³), Presión (kPa) y Gravedad local (m/s²) en la misma fila',
      ['N° Sorteo', 'Año', 'Fecha', 'Día del Sorteo', `${P}1`, `${P}2`, `${P}3`, `${P}4`, `${P}5`, 'Super Balota', 'Combinación Oficial', 'Suma Balotas', 'Temp. a la hora del sorteo (°C)', 'Densidad del aire (kg/m³)', 'Presión (kPa)', 'Gravedad local (m/s²)'],
      [10, 7, 12, 12, 6, 6, 6, 6, 6, 8, 26, 10, 12, 13, 10, 12]);
    for (const d of list) {
      const ns = d.stages[0].map(k => k + 1).sort((a, b) => a - b), sb = d.stages[1] ? d.stages[1][0] + 1 : null, e = d.env || {}, wd = dow(d.fecha);
      const r = ws.addRow([d.sorteo, d.fecha ? +d.fecha.slice(0, 4) : null, dateOf(d.fecha), wd !== null ? DIAS[wd] : '', ...ns, sb, `${ns.map(pad).join(' - ')} + ${pad(sb)}`, ns.reduce((a, b) => a + b, 0), e.tempC ?? null, null, e.presKPa ?? null, e.g ?? null]);
      dateCell(r, 3); densityFormula(ws, r, 13, 14, 15, d.env);
    }
  };
  sheetFor('Baloto_Tradicional', B, 'B'); sheetFor('Baloto_Revancha', R, 'R');
  const byRev = new Map(R.map(d => [d.sorteo, d]));
  const years = [...new Set(B.map(d => d.fecha && d.fecha.slice(0, 4)).filter(Boolean))].sort().reverse();
  for (const y of years) {
    const ws = wb.addWorksheet(`Sorteos_${y}`), list = B.filter(d => d.fecha && d.fecha.startsWith(y));
    titled(ws, `HISTÓRICO DE RESULTADOS BALOTO Y REVANCHA - AÑO ${y}`, `Registro cronológico ${y} (${list.length} sorteos) con Día del sorteo, Densidad del aire (kg/m³), Presión (kPa) y Gravedad local (m/s²)`,
      ['N° Sorteo', 'Fecha', 'Día del Sorteo', 'B1', 'B2', 'B3', 'B4', 'B5', 'Super Balota (B)', 'Combinación Baloto', 'R1', 'R2', 'R3', 'R4', 'R5', 'Super Balota (R)', 'Combinación Revancha', 'Temp. a la hora del sorteo (°C)', 'Densidad del aire (kg/m³)', 'Presión (kPa)', 'Gravedad local (m/s²)'],
      [10, 12, 12, 5, 5, 5, 5, 5, 9, 24, 5, 5, 5, 5, 5, 9, 24, 12, 13, 10, 12]);
    for (const d of list) {
      const ns = d.stages[0].map(k => k + 1).sort((a, b) => a - b), sb = d.stages[1][0] + 1, rv = byRev.get(d.sorteo), e = d.env || {}, wd = dow(d.fecha);
      const rn = rv ? rv.stages[0].map(k => k + 1).sort((a, b) => a - b) : [null, null, null, null, null], rsb = rv ? rv.stages[1][0] + 1 : null;
      const r = ws.addRow([d.sorteo, dateOf(d.fecha), wd !== null ? DIAS[wd] : '', ...ns, sb, `${ns.map(pad).join(' - ')} + ${pad(sb)}`, ...rn, rsb, rv ? `${rn.map(pad).join(' - ')} + ${pad(rsb)}` : '', e.tempC ?? null, null, e.presKPa ?? null, e.g ?? null]);
      dateCell(r, 2); densityFormula(ws, r, 18, 19, 20, d.env);
    }
  }
  reportSheet(wb, rep, ['baloto', 'revancha']);
  extraSheets(wb, extras, ['Baloto', 'Baloto Revancha']);
  await wb.xlsx.writeFile(file); return file;
}

// Hojas extra de la v1.6: correcciones hechas al verificar contra baloto.com y predicciones registradas antes de cada sorteo
function extraSheets(wb, extras, juegos) {
  const corr = (extras.correcciones || []).filter(r => juegos.includes(r[0]));
  const ws = wb.addWorksheet('Correcciones_datos');
  titled(ws, 'CORRECCIONES DEL HISTÓRICO FRENTE A LA FUENTE OFICIAL (baloto.com)', corr.length ? 'Lo que estaba mal en el histórico anterior (Excel original o descargas) y cómo quedó. El histórico de las otras hojas ya está corregido.' : 'Sin diferencias con la fuente oficial.',
    ['Juego', 'Corrección', 'Fecha', 'N° guardado', 'N° oficial', 'Balotas guardadas', 'Balotas oficiales', 'Origen del dato'], [14, 44, 12, 12, 12, 34, 40, 36]);
  for (const r of corr) ws.addRow(r);
  const ver = (extras.verificacion || []).filter(r => juegos.includes(r[0]));
  const wv = wb.addWorksheet('Verificacion_prospectiva');
  titled(wv, 'PREDICCIONES REGISTRADAS ANTES DE CADA SORTEO Y SU RESULTADO', 'Cada fila quedó guardada con fecha y huella SHA-256 antes del sorteo. Factor de apuesta: > 1 ganó contra el azar, < 1 perdió; el producto de los factores es el e-valor (evidencia si ≥ 20).',
    ['Juego', 'Sorteo', 'Registrado', 'Huella SHA-256', 'Modelo', 'Balotas elegidas', 'Fecha del sorteo', 'Resultado oficial', 'Aciertos', 'Factor de apuesta', 'Nota'], [14, 9, 22, 30, 12, 30, 14, 30, 9, 12, 40]);
  for (const r of ver) wv.addRow(r);
}
async function exportAll(history, rep, folder, extras = {}) {
  const a = await writeColorlotoMiloto(history, rep, path.join(folder, 'Historico_ColorLoto_y_MiLoto_actualizado.xlsx'), extras);
  const b = await writeBaloto(history, rep, path.join(folder, 'Historico_Baloto_Revancha_actualizado.xlsx'), extras);
  return [a, b];
}
// Libro genérico de tablas con filtros automáticos (reporte del explorador de situaciones)
async function writeTables(sheets, file) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Cámara de Sorteos 3D';
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31));
    let r0 = 1;
    if (sh.title) { ws.addRow([sh.title]).font = { bold: true, size: 14 }; r0++; }
    if (sh.note) { ws.addRow([sh.note]).font = { italic: true, color: { argb: 'FF5B6782' } }; r0++; }
    styleHeader(ws.addRow(sh.headers));
    for (const row of sh.rows) {
      const r = ws.addRow(row);
      if (sh.highlightCol != null) { const v = row[sh.highlightCol]; if (typeof v === 'number' && v >= (sh.highlightMin ?? Infinity)) r.getCell(sh.highlightCol + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8A046' } }; }
    }
    ws.autoFilter = { from: { row: r0, column: 1 }, to: { row: r0 + sh.rows.length, column: sh.headers.length } };
    ws.views = [{ state: 'frozen', ySplit: r0 }];
    (sh.widths || sh.headers.map(h => Math.min(40, Math.max(10, String(h).length + 2)))).forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  }
  await wb.xlsx.writeFile(file); return file;
}
module.exports = { exportAll, writeTables };
