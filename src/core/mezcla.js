// ¿La máquina olvida el orden en que entraron las balotas?
// Se simulan R sorteos por cada tiempo de mezcla y se mira el puesto de carga (0 = primera en entrar,
// N-1 = última) de las balotas extraídas. Con mezcla completa el puesto medio es (N-1)/2 y la primera
// extraída puede ser cualquiera. Si la máquina "recuerda", las últimas en entrar (arriba de la pila)
// salen antes. Es la pregunta de ergodicidad: si quedan regiones del espacio de estados que no se mezclan
// (conjuntos invariantes), el resultado depende de cómo se cargó la máquina.
import { runDraw } from './physics3d.js';

export function memoriaDeMezcla(stage, params, { tiempos = [1, 2.5, 5, 10, 20], R = 30, semilla = 5000, onProg = null } = {}) {
  const N = stage.balls.length, k = stage.draw, mu = (N - 1) / 2, sdU = Math.sqrt((N * N - 1) / 12);
  const filas = []; let hechos = 0; const todasPrimeras = [], todasCargas = [];
  for (const t of tiempos) {
    const cargas = [], primeras = []; let ultimas = 0;
    for (let s = 0; s < R; s++) {
      const p = Object.assign({}, params, { tMix: t, loadMode: 'vertido' });
      const res = runDraw({ stages: [stage] }, [p], (semilla + s * 7919) >>> 0)[0];
      res.forEach((b, j) => { cargas.push(b.load); todasCargas.push(b.load); if (j === 0) { primeras.push(b.load); todasPrimeras.push(b.load); } if (b.load >= 0.75 * N) ultimas++; });
      hechos++; if (onProg) onProg(hechos, tiempos.length * R);
    }
    const m = cargas.reduce((a, b) => a + b, 0) / Math.max(1, cargas.length);
    const se = sdU / Math.sqrt(Math.max(1, cargas.length)) * Math.sqrt((N - k) / (N - 1));
    const mf = primeras.reduce((a, b) => a + b, 0) / Math.max(1, primeras.length), sef = sdU / Math.sqrt(Math.max(1, primeras.length));
    filas.push({ tMix: t, sorteos: primeras.length, puestoMedio: m, zTodas: (m - mu) / se, puestoPrimera: mf, zPrimera: (mf - mu) / sef, fraccUltimas: ultimas / Math.max(1, cargas.length), esperado: mu });
  }
  // menor tiempo a partir del cual la memoria ya no se distingue (|z| < 2 en ambas medidas, en ese y todos los mayores)
  let olvida = null;
  for (let i = filas.length - 1; i >= 0; i--) { const f = filas[i]; if (Math.abs(f.zTodas) < 2 && Math.abs(f.zPrimera) < 2) olvida = f.tMix; else break; }
  // todos los tiempos juntos: más potencia para ver una memoria pequeña pero persistente
  const mP = todasPrimeras.reduce((a, b) => a + b, 0) / Math.max(1, todasPrimeras.length), mT = todasCargas.reduce((a, b) => a + b, 0) / Math.max(1, todasCargas.length);
  const conjunto = { primeras: todasPrimeras.length, puestoPrimera: mP, zPrimera: (mP - mu) / (sdU / Math.sqrt(Math.max(1, todasPrimeras.length))), puestoMedio: mT, zTodas: (mT - mu) / (sdU / Math.sqrt(Math.max(1, todasCargas.length)) * Math.sqrt((N - k) / (N - 1))) };
  const algunaSignificativa = filas.some(f => Math.abs(f.zTodas) >= 2 || Math.abs(f.zPrimera) >= 2);
  return { N, k, R, filas, olvidaDesde: algunaSignificativa ? olvida : null, conjunto, algunaSignificativa };
}
