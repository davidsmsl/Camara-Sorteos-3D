// Posición aproximada de la Luna y el Sol (precisión ~0,5°, suficiente para la marea en la simulación).
// Algoritmos de baja precisión de efemérides (términos principales de la teoría lunar).
const RAD = Math.PI / 180, DEG = 180 / Math.PI;
const norm360 = (x) => ((x % 360) + 360) % 360;

// Días desde J2000.0 (2000-01-01 12:00 TT)
const jd = (date) => date.getTime() / 86400000 + 2440587.5;
const d2000 = (date) => jd(date) - 2451545.0;

function sunEcliptic(d) {
  const g = norm360(357.529 + 0.98560028 * d) * RAD;
  const q = norm360(280.459 + 0.98564736 * d);
  const L = norm360(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
  const R = 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g); // UA
  return { lon: L, lat: 0, distKm: R * 149597870.7 };
}

function moonEcliptic(d) {
  const T = d / 36525;
  const Lp = norm360(218.3164477 + 481267.88123421 * T);  // longitud media
  const D = norm360(297.8501921 + 445267.1114034 * T) * RAD; // elongación media
  const M = norm360(357.5291092 + 35999.0502909 * T) * RAD;  // anomalía del Sol
  const Mp = norm360(134.9633964 + 477198.8675055 * T) * RAD; // anomalía de la Luna
  const F = norm360(93.2720950 + 483202.0175233 * T) * RAD;   // argumento de latitud
  const lon = Lp + 6.289 * Math.sin(Mp) + 1.274 * Math.sin(2 * D - Mp) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * Mp)
    - 0.186 * Math.sin(M) - 0.114 * Math.sin(2 * F) + 0.059 * Math.sin(2 * D - 2 * Mp) + 0.057 * Math.sin(2 * D - M - Mp)
    + 0.053 * Math.sin(2 * D + Mp) + 0.046 * Math.sin(2 * D - M) - 0.041 * Math.sin(M - Mp) - 0.035 * Math.sin(D) - 0.030 * Math.sin(M + Mp);
  const lat = 5.128 * Math.sin(F) + 0.281 * Math.sin(Mp + F) + 0.278 * Math.sin(Mp - F) + 0.173 * Math.sin(2 * D - F);
  const distKm = 385001 - 20905 * Math.cos(Mp) - 3699 * Math.cos(2 * D - Mp) - 2956 * Math.cos(2 * D) - 570 * Math.cos(2 * Mp);
  return { lon: norm360(lon), lat, distKm };
}

function toHorizontal(eclLon, eclLat, date, latDeg, lonDeg) {
  const d = d2000(date), eps = (23.4393 - 3.563e-7 * d) * RAD;
  const l = eclLon * RAD, b = eclLat * RAD;
  const ra = Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l));
  const dec = Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l));
  const gmst = norm360(280.46061837 + 360.98564736629 * d);
  const H = (gmst + lonDeg) * RAD - ra, phi = latDeg * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H) * Math.cos(dec), Math.cos(phi) * Math.sin(dec) - Math.sin(phi) * Math.cos(dec) * Math.cos(H));
  return { elev: alt * DEG, az: norm360(az * DEG), ra: norm360(ra * DEG), dec: dec * DEG };
}

// Hora local de Bogotá (UTC−5, sin horario de verano) → Date UTC
export function bogotaDate(iso, hhmm = '22:00') { const [h, m] = hhmm.split(':').map(Number); const [y, mo, dd] = iso.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, dd, h + 5, m)); }

export function skyAt(date, lat = 4.61, lon = -74.08) {
  const d = d2000(date), mE = moonEcliptic(d), sE = sunEcliptic(d);
  const moon = toHorizontal(mE.lon, mE.lat, date, lat, lon), sun = toHorizontal(sE.lon, 0, date, lat, lon);
  const elong = norm360(mE.lon - sE.lon);
  const illum = (1 - Math.cos(elong * RAD)) / 2;
  const fase = elong < 22.5 || elong >= 337.5 ? 'luna nueva' : elong < 67.5 ? 'creciente' : elong < 112.5 ? 'cuarto creciente' : elong < 157.5 ? 'gibosa creciente' : elong < 202.5 ? 'luna llena' : elong < 247.5 ? 'gibosa menguante' : elong < 292.5 ? 'cuarto menguante' : 'menguante';
  return {
    moonElev: +moon.elev.toFixed(2), moonAz: +moon.az.toFixed(2), moonDistKm: Math.round(mE.distKm),
    sunElev: +sun.elev.toFixed(2), sunAz: +sun.az.toFixed(2), sunDistKm: Math.round(sE.distKm),
    elongacion: +elong.toFixed(1), iluminacion: +illum.toFixed(3), fase,
  };
}

// Hora habitual de cada sorteo (hora de Bogotá)
export const DRAW_TIME = { colorloto: '22:00', baloto: '23:00', revancha: '23:00', miloto: '22:00' };
