// Convierte los Excel del usuario en los datos incluidos con la app: node scripts/excel-a-semilla.mjs a.xlsx b.xlsx
import XLSX from 'xlsx';
import fs from 'node:fs';
import { importWorkbook } from '../src/core/importers.js';
const all = { colorloto: [], miloto: [], baloto: [], revancha: [] }, reports = [];
for (const f of process.argv.slice(2)) {
  const wb = XLSX.readFile(f, { cellDates: false });
  const sheets = Object.fromEntries(wb.SheetNames.map(n => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })]));
  const r = importWorkbook(sheets, 'Excel del usuario (oct 2026)');
  for (const g of Object.keys(all)) all[g].push(...r.draws[g]);
  reports.push({ archivo: f.split('/').pop(), resumen: r.summary, hojas: r.report.map(x => ({ hoja: x.hoja, filas: x.filas, invalidas: x.invalidas.length })) });
}
fs.writeFileSync(new URL('../src/data/semilla.json', import.meta.url), JSON.stringify({ creado: '2026-10-20', verificacion: 'Muestreo contra baloto.com: Baloto/Revancha 2256, 2400, 2720–2724; ColorLoto 75, 219–228 (números); MiLoto 616–625.', draws: all }));
console.log(JSON.stringify(reports, null, 1));
