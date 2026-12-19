// Ambiente real a la hora de cada sorteo (Open-Meteo: reanálisis ERA5 del servicio europeo Copernicus).
// Gratis y sin clave. El archivo histórico tiene unos 5 días de retraso; los días recientes se piden al
// pronóstico con "past_days". Reemplaza las columnas aproximadas del Excel (temperatura y presión casi constantes).
// Nota física: los sorteos son en estudio cerrado; la presión del aire sí es la misma adentro y afuera,
// la temperatura interior la controla el aire acondicionado. Por eso la presión es la variable que importa.
export const BOGOTA = { lat: 4.61, lon: -74.08 };
const VARS = 'temperature_2m,relative_humidity_2m,surface_pressure';

export function urlArchivo(desde, hasta, { lat = BOGOTA.lat, lon = BOGOTA.lon } = {}) {
  return `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${desde}&end_date=${hasta}&hourly=${VARS}&timezone=America%2FBogota`;
}
export function urlReciente({ lat = BOGOTA.lat, lon = BOGOTA.lon, dias = 92 } = {}) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&past_days=${dias}&forecast_days=1&hourly=${VARS}&timezone=America%2FBogota`;
}

// JSON de Open-Meteo → Map('AAAA-MM-DDTHH:00' → {tempC, RH, presKPa})
export function leerClima(json, mapa = new Map()) {
  const h = json && json.hourly; if (!h || !Array.isArray(h.time)) return mapa;
  const u = (json.hourly_units || {}).surface_pressure || 'hPa';
  const fP = /kpa/i.test(u) ? 1 : 0.1; // hPa → kPa
  for (let i = 0; i < h.time.length; i++) {
    const t = h.temperature_2m && h.temperature_2m[i], rh = h.relative_humidity_2m && h.relative_humidity_2m[i], p = h.surface_pressure && h.surface_pressure[i];
    if (t == null && p == null) continue;
    mapa.set(h.time[i], { tempC: t ?? null, RH: rh ?? null, presKPa: p != null ? +(p * fP).toFixed(3) : null });
  }
  return mapa;
}

// Ambiente a la hora del sorteo (hh:mm local; se toma la hora en punto más cercana)
export function ambienteSorteo(mapa, fecha, hhmm = '22:00') {
  if (!fecha) return null;
  let [h, m] = hhmm.split(':').map(Number); if (m >= 30) h += 1;
  let f = fecha;
  if (h >= 24) { const d = new Date(fecha + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); f = d.toISOString().slice(0, 10); h -= 24; }
  const v = mapa.get(`${f}T${String(h).padStart(2, '0')}:00`);
  return v && v.presKPa != null ? Object.assign({}, v, { fuente: 'Open-Meteo (ERA5), hora del sorteo' }) : null;
}

// Rangos de fechas a pedir: archivo hasta hace 6 días; lo más reciente, al pronóstico con días pasados
export function plan(fechas, hoy = new Date()) {
  const F = [...new Set(fechas.filter(Boolean))].sort(); if (!F.length) return [];
  const corte = new Date(hoy.getTime() - 6 * 864e5).toISOString().slice(0, 10);
  const out = [];
  const viejas = F.filter(f => f <= corte);
  if (viejas.length) {
    // por años para no pedir archivos enormes
    const y0 = +viejas[0].slice(0, 4), y1 = +viejas[viejas.length - 1].slice(0, 4);
    for (let y = y0; y <= y1; y++) {
      const a = viejas.filter(f => f.startsWith(String(y))); if (!a.length) continue;
      out.push(urlArchivo(a[0], a[a.length - 1]));
    }
  }
  if (F.some(f => f > corte)) out.push(urlReciente());
  return out;
}
