// Motor físico 3D de una máquina de sorteo neumática (globo esférico de acrílico).
// Unidades SI. Ejes: x = este, y = arriba, z = norte. Centro del globo en el origen.
// Sin dependencias: se usa igual en la ventana, en el worker y en las pruebas de node.

export const T_SETTLE = 1.5; // s de reposo antes de encender el aire

export const DEFAULT_PARAMS = {
  chamber: 'esfera', // forma de la cámara: 'esfera' (globo) o 'cilindro'
  Rc: 0.30,        // radio interior de la cámara (m)
  Hc: 0.60,        // altura interior del cilindro (m); no se usa en la esfera
  Rb: 0.02,        // radio de la balota (m)
  mass: 0.0027,    // masa nominal (kg)
  massTol: 0.3,    // desviación típica de masa entre balotas (%)
  biasKeys: [],    // claves de balotas con masa alterada
  biasPct: 0,      // alteración de masa de esas balotas (%)
  massOffsets: {}, // {clave: % de masa} por balota (p. ej. estimado del histórico)
  e: 0.85,         // restitución balota-balota
  ew: 0.75,        // restitución balota-pared
  mu: 0.25,        // fricción de contacto (Coulomb)
  U: 4.0,          // velocidad característica de la recirculación (vórtice de Hill) (m/s)
  jetU: 13,        // velocidad del aire en la boca del soplador inferior (m/s); con 13 las balotas se reparten en toda la altura
  jetD: 0.30,      // diámetro de la boca del soplador (m): con ~0,3 m, cerca del 90 % de las balotas queda en el aire
  swirl: 4,        // giro azimutal del aire (rad/s en el eje)
  ti: 0.40,        // intensidad de turbulencia (fracción de la velocidad local)
  tau: 0.04,       // tiempo de correlación de la turbulencia (s)
  suctS: 12,       // velocidad del aire dentro del tubo de succión (m/s)
  tubeR: 0.05,     // radio interior del tubo de succión (m); mucho mayor que la balota
  tubeDepth: 0.67, // el tubo baja desde la tapa hasta esta fracción de la altura interior
  tMix: 10,        // mezcla antes de abrir la succión (s)
  tGap: 3,         // pausa entre extracciones (s)
  alt: 2600,       // altitud (m s. n. m.)
  tempC: 16,       // temperatura (°C)
  RH: 60,          // humedad relativa (%)
  presKPa: 0,      // presión medida (kPa); 0 = calcularla con la altitud
  lat: 4.61,       // latitud (°)
  moonElev: 45,    // elevación de la Luna (°)
  moonAz: 90,      // azimut de la Luna (° desde el norte)
  moonDistKm: 384400, // distancia Tierra–Luna (varía entre ~356.000 y ~407.000 km)
  sunElev: -45,    // elevación del Sol (°); los sorteos son de noche
  sunAz: 270,      // azimut del Sol (°)
  turb: true,
  loadMode: 'vertido', // 'vertido': entran una a una por la compuerta superior en orden aleatorio; 'uniforme': posiciones aleatorias directas
  loadGap: 0.07,   // s entre balotas al verter
  voidage: 0,      // 1 = arrastre en suspensión densa (Di Felice 1994): entre muchas balotas el aire empuja más que sobre una sola
  rVoid: 3,        // radio de la esfera donde se mide la densidad local, en radios de balota
  dt: 1 / 1000,
};

// Fracción del volumen de una esfera de radio R que queda detrás de un plano a distancia d del centro
function capFrac(d, R) { const h = R - Math.max(-R, Math.min(R, d)); return h * h * (3 * R - h) / (4 * R * R * R); }

export function rng(seed) {
  let a = seed >>> 0;
  return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function gaussFactory(r) {
  let spare = null;
  return function () {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u = 0; while (u === 0) u = r(); const v = r();
    const m = Math.sqrt(-2 * Math.log(u)); spare = m * Math.sin(2 * Math.PI * v); return m * Math.cos(2 * Math.PI * v);
  };
}

// Propiedades del entorno: aire húmedo, gravedad local, rotación terrestre, marea lunar.
export function environment(p) {
  const h = p.alt, Tk = p.tempC + 273.15;
  const P = p.presKPa > 0 ? p.presKPa * 1000 : 101325 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
  const es = 610.94 * Math.exp(17.625 * p.tempC / (p.tempC + 243.04));
  const pv = Math.min(P * 0.5, (p.RH / 100) * es);
  const rho = (P - pv) / (287.05 * Tk) + pv / (461.5 * Tk);
  const phi = p.lat * Math.PI / 180;
  const g = 9.780327 * (1 + 0.0053024 * Math.sin(phi) ** 2 - 0.0000058 * Math.sin(2 * phi) ** 2) - 3.086e-6 * h;
  const Om = 7.2921159e-5;
  const muA = 1.458e-6 * Math.pow(Tk, 1.5) / (Tk + 110.4); // Sutherland
  // Marea lunar: a = (GM R / d^3) (3 (r̂·d̂) d̂ − r̂), proyectada al marco local
  // Mareas de la Luna y del Sol: a = (GM R / d³) (3 (ẑ·d̂) d̂ − ẑ) en el marco local (x este, y arriba, z norte)
  const tideOf = (GM, distM, elevDeg, azDeg) => {
    const k = GM * 6.371e6 / Math.pow(distM, 3), el = elevDeg * Math.PI / 180, az = azDeg * Math.PI / 180;
    const dx = Math.cos(el) * Math.sin(az), dy = Math.sin(el), dz = Math.cos(el) * Math.cos(az);
    return { k, v: [k * 3 * dy * dx, k * (3 * dy * dy - 1), k * 3 * dy * dz] };
  };
  const tm = tideOf(4.9048695e12, (p.moonDistKm || 384400) * 1000, p.moonElev, p.moonAz);
  const ts = tideOf(1.32712440018e20, 1.496e11, p.sunElev ?? -45, p.sunAz ?? 270);
  const tid = tm.k, tidSun = ts.k;
  const tidal = [tm.v[0] + ts.v[0], tm.v[1] + ts.v[1], tm.v[2] + ts.v[2]];
  return { P, pv, rho, g, muA, Tk, Omega: [0, Om * Math.sin(phi), Om * Math.cos(phi)], tid, tidSun, tidal };
}

// Coeficiente de arrastre de una esfera (Clift y Gauvin), válido hasta Re ≈ 3·10^5
export function dragCoef(Re) {
  if (Re < 1e-6) return 0;
  return 24 / Re * (1 + 0.15 * Math.pow(Re, 0.687)) + 0.42 / (1 + 42500 * Math.pow(Re, -1.16));
}

// Campo de velocidad del aire dentro de la cámara (centro en el origen).
// Esfera: vórtice esférico de Hill. Cilindro: recirculación toroidal con función de corriente
//   ψ = A ρ² (1 − ρ²/R²) cos²(π y / H), que es incompresible y no atraviesa paredes, tapa ni fondo.
// En ambos casos sube por el eje y baja por las paredes; se suman el chorro del soplador inferior,
// un giro azimutal y el sumidero de succión en la boca del tubo superior.
export function chamberTop(p) { return p.chamber === 'cilindro' ? p.Hc / 2 : p.Rc; }
// altura (y) de la boca del tubo de succión, que entra por la tapa y baja dentro de la cámara
export function mouthY(p) { const t = chamberTop(p); return t - p.tubeDepth * 2 * t; }
export function airVelocity(p, x, y, z, jetsOn, suctionOn, out) {
  let ux = 0, uy = 0, uz = 0;
  const a = p.Rc, a2 = a * a, rc2 = x * x + z * z, rc = Math.sqrt(rc2), top = chamberTop(p);
  const cyl = p.chamber === 'cilindro', ym = mouthY(p);
  // dentro del tubo solo hay corriente de succión (sube) o aire quieto si la válvula está cerrada
  if (rc < p.tubeR && y > ym) { out[0] = 0; out[1] = suctionOn ? p.suctS : 0; out[2] = 0; return out; }
  const inside = cyl ? (rc2 < a2 && Math.abs(y) < top) : (rc2 + y * y < a2);
  if (jetsOn && inside) {
    let ur, sw;
    if (cyl) {
      const A = 0.75 * p.U, H = p.Hc, c = Math.cos(Math.PI * y / H), g = c * c, gp = -(Math.PI / H) * Math.sin(2 * Math.PI * y / H);
      uy += A * g * (2 - 4 * rc2 / a2);
      ur = -A * rc * (1 - rc2 / a2) * gp;
      sw = p.swirl * (1 - rc2 / a2) * g;
    } else {
      const k = 1.5 * p.U, r2 = rc2 + y * y;
      uy += k * (1 - (2 * rc2 + y * y) / a2);
      ur = k * rc * y / a2;
      sw = p.swirl * (1 - r2 / a2);
    }
    if (rc > 1e-9) { ux += ur * x / rc; uz += ur * z / rc; }
    ux += -sw * z; uz += sw * x;
    const s = y + top;
    if (s > 0) {
      const Uc = p.jetU * Math.min(1, 6 * p.jetD / s);
      const b = 0.5 * p.jetD + 0.1 * s;
      uy += Uc * Math.exp(-0.693 * rc2 / (b * b));
    }
  }
  if (suctionOn) {
    // sumidero en la boca: el aire converge hacia la boca desde abajo y los lados
    const dx = -x, dy = ym - y, dz = -z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 0.3 && d > 1e-9) { const sp = p.suctS * Math.min(1, (p.tubeR / d) ** 2) * (y < ym ? 1 : 0.5); ux += sp * dx / d; uy += sp * dy / d; uz += sp * dz / d; }
  }
  out[0] = ux; out[1] = uy; out[2] = uz;
  return out;
}

// Parámetros efectivos de una etapa: los del juego + la geometría propia de esa máquina.
export function stageParams(params, stage) {
  const base = Object.assign({}, DEFAULT_PARAMS, params || {});
  return Object.assign(base, stage.machine || {}, ((params || {}).geom || {})[stage.id] || {});
}

// Crea una simulación de una etapa (una máquina) con las balotas indicadas.
export function createSim(params, stage, seed) {
  const p = Object.assign({}, DEFAULT_PARAMS, params);
  const r = rng(seed), gauss = gaussFactory(r);
  const N = stage.balls.length, Rb = p.Rb, Rc = p.Rc, cyl = p.chamber === 'cilindro', Hh = p.Hc / 2, top = chamberTop(p), ym = mouthY(p), tR = p.tubeR;
  const hitsPipe = (px, py, pz) => py > ym - Rb && Math.abs(Math.sqrt(px * px + pz * pz) - tR) < Rb * 1.05;
  const x = new Float64Array(N), y = new Float64Array(N), z = new Float64Array(N);
  const vx = new Float64Array(N), vy = new Float64Array(N), vz = new Float64Array(N);
  const wx = new Float64Array(N), wy = new Float64Array(N), wz = new Float64Array(N);
  const qw = new Float64Array(N), qx = new Float64Array(N), qy = new Float64Array(N), qz = new Float64Array(N);
  const ux = new Float64Array(N), uy = new Float64Array(N), uz = new Float64Array(N);
  const m = new Float64Array(N), I = new Float64Array(N), alive = new Uint8Array(N), capT = new Float64Array(N);
  const nb = new Float64Array(N), nb2 = new Float64Array(N), eps = new Float64Array(N).fill(1); // vecinas cercanas y porosidad local
  const keys = stage.balls.map(b => b.key);
  const bias = new Set(p.biasKeys || []);
  // Carga inicial. El orden de ingreso es una permutación aleatoria de las balotas.
  const order = [...Array(N).keys()];
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
  const insertAt = new Float64Array(N).fill(0);
  for (let i = 0; i < N; i++) {
    m[i] = p.mass * (1 + p.massTol / 100 * gauss()) * (bias.has(keys[i]) ? 1 + p.biasPct / 100 : 1) * (1 + ((p.massOffsets || {})[keys[i]] || 0) / 100);
    I[i] = 2 / 3 * m[i] * Rb * Rb; // esfera hueca de pared delgada
    const u1 = r(), u2 = r(), u3 = r(); // orientación aleatoria uniforme
    qw[i] = Math.sqrt(1 - u1) * Math.sin(2 * Math.PI * u2); qx[i] = Math.sqrt(1 - u1) * Math.cos(2 * Math.PI * u2);
    qy[i] = Math.sqrt(u1) * Math.sin(2 * Math.PI * u3); qz[i] = Math.sqrt(u1) * Math.cos(2 * Math.PI * u3);
  }
  if (p.loadMode === 'uniforme') {
    for (let o = 0; o < N; o++) {
      const i = order[o]; let ok = false, k = 0;
      while (!ok && k < 20000) {
        const px = (r() * 2 - 1) * (Rc - Rb), pz = (r() * 2 - 1) * (Rc - Rb);
        const py = cyl ? -Hh + Rb + r() * (Hh - Rb) : -(r()) * (Rc - Rb) * 0.95; k++;
        if (cyl ? px * px + pz * pz > (Rc - Rb * 1.05) ** 2 : px * px + py * py + pz * pz > (Rc - Rb * 1.05) ** 2) continue;
        if (hitsPipe(px, py, pz) || (py > ym && Math.sqrt(px * px + pz * pz) < tR)) continue;
        ok = true;
        for (let q = 0; q < o; q++) { const j = order[q]; if ((x[j] - px) ** 2 + (y[j] - py) ** 2 + (z[j] - pz) ** 2 < (2.05 * Rb) ** 2) { ok = false; break; } }
        if (ok) { x[i] = px; y[i] = py; z[i] = pz; }
      }
      alive[i] = 1;
    }
  } else {
    // vertido: cada balota espera su turno (alive = 2) y cae desde la compuerta superior con un leve desvío aleatorio
    for (let o = 0; o < N; o++) {
      const i = order[o]; insertAt[i] = o * p.loadGap * (0.7 + 0.6 * r());
      if (o) insertAt[i] = Math.max(insertAt[i], insertAt[order[o - 1]] + 0.02);
      // compuerta de carga junto al tubo (el tubo ocupa el centro de la tapa)
      const ang = r() * 2 * Math.PI, rad = Math.min(Rc - Rb * 1.5, tR + Rb + 0.008 + r() * 0.02);
      x[i] = rad * Math.cos(ang); z[i] = rad * Math.sin(ang);
      y[i] = cyl ? top - Rb - 0.01 : Math.sqrt(Math.max(0, (Rc - Rb) ** 2 - rad * rad)) - 0.01;
      vx[i] = (r() - 0.5) * 0.4; vz[i] = (r() - 0.5) * 0.4; vy[i] = -0.5 - r() * 0.5;
      alive[i] = 2;
    }
  }
  const tAir = p.loadMode === 'uniforme' ? T_SETTLE : insertAt[order[N - 1]] + 1.6;
  if (p.perturb) x[0] += p.perturb;

  const S = {
    p, stage, N, keys, order, insertAt, tAir, rest: null, eps, x, y, z, vx, vy, vz, wx, wy, wz, qw, qx, qy, qz, m, I, alive, capT,
    t: 0, drawn: [], offUntil: 0, pending: p.loadMode === 'uniforme' ? 0 : N, done: false, env: environment(p), steps: 0,
    tEnd: tAir + p.tMix + stage.draw * p.tGap + 120,
  };
  S.setParams = function (patch) { Object.assign(p, patch); S.env = environment(p); };
  S.flags = function () {
    const t = S.t;
    return [t >= tAir, !S.done && t >= tAir + p.tMix && t >= S.offUntil && S.drawn.length < stage.draw];
  };
  S.phase = function () {
    if (S.done) return 'fin';
    if (S.t < tAir) return S.pending ? 'carga' : 'reposo';
    if (S.t < tAir + p.tMix) return 'mezcla';
    return S.flags()[1] ? 'succion' : 'valvula';
  };

  const u = [0, 0, 0];
  S.step = function (dt) {
    if (S.done) return;
    const E = S.env, fl = S.flags(), jOn = fl[0], sOn = fl[1];
    // ingreso de balotas pendientes (si la compuerta está libre)
    if (S.pending) {
      let pend = 0;
      for (let i = 0; i < N; i++) {
        if (alive[i] !== 2) continue;
        if (S.t >= insertAt[i]) {
          let free = true;
          for (let j = 0; j < N; j++) if (alive[j] === 1 && (x[j] - x[i]) ** 2 + (y[j] - y[i]) ** 2 + (z[j] - z[i]) ** 2 < (2.1 * Rb) ** 2) { free = false; break; }
          if (free) alive[i] = 1; else { insertAt[i] += 0.02; pend++; }
        } else pend++;
      }
      S.pending = pend;
    }
    // posiciones de reposo justo antes de encender el aire (para estudiar su influencia)
    if (jOn && !S.rest) { S.rest = { x: Array.from(x), y: Array.from(y), z: Array.from(z) }; }
    const A = Math.PI * Rb * Rb, V = 4 / 3 * Math.PI * Rb ** 3, mAdd = 0.5 * E.rho * V;
    const Ox = E.Omega[0], Oy = E.Omega[1], Oz = E.Omega[2];
    const decay = 1 - dt / p.tau, spinDecay = 1 - dt / 1.5;
    const vo = p.voidage > 0, Rv = (p.rVoid || 3) * Rb, vRatio = (Rb / Rv) ** 3;
    for (let i = 0; i < N; i++) {
      if (alive[i] !== 1) continue;
      airVelocity(p, x[i], y[i], z[i], jOn, sOn, u);
      // porosidad local ε: 1 = aire libre; ~0,4 = balotas apretadas (se cuenta en el paso anterior)
      let ep = 1;
      if (vo) {
        let fin = 1;
        if (cyl) { fin -= capFrac(y[i] + Hh, Rv) + capFrac(Hh - y[i], Rv) + capFrac(Rc - Math.sqrt(x[i] * x[i] + z[i] * z[i]), Rv); }
        else fin -= capFrac(Rc - Math.sqrt(x[i] * x[i] + y[i] * y[i] + z[i] * z[i]), Rv);
        ep = Math.max(0.4, 1 - (1 + nb[i]) * vRatio / Math.max(0.35, fin));
        eps[i] = ep;
      }
      if (p.turb && jOn) {
        const Um = Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]), sg = p.ti * Um + 0.3, c1 = sg * Math.sqrt(2 * dt / p.tau);
        ux[i] = ux[i] * decay + c1 * gauss(); uy[i] = uy[i] * decay + c1 * gauss(); uz[i] = uz[i] * decay + c1 * gauss();
      } else { ux[i] *= decay; uy[i] *= decay; uz[i] *= decay; }
      // con suspensión densa el aire pasa entre las balotas más rápido (velocidad intersticial u/ε)
      const ie = 1 / ep;
      const rx = (u[0] + ux[i]) * ie - vx[i], ry = (u[1] + uy[i]) * ie - vy[i], rz = (u[2] + uz[i]) * ie - vz[i];
      const ur = Math.sqrt(rx * rx + ry * ry + rz * rz);
      let fx = 0, fy = 0, fz = 0;
      if (ur > 1e-9) {
        const Re = E.rho * ur * 2 * Rb * ep / E.muA;
        let k = 0.5 * E.rho * dragCoef(Re) * A * ur;
        // Di Felice (1994): F = F_sola · ε^(2−χ), χ = 3,7 − 0,65·exp(−(1,5 − log10 Re)²/2)
        if (ep < 0.999) { const lr = Math.log10(Math.max(Re, 1e-3)); k *= Math.pow(ep, 2 - (3.7 - 0.65 * Math.exp(-((1.5 - lr) ** 2) / 2))); }
        fx += k * rx; fy += k * ry; fz += k * rz;
        const w = Math.sqrt(wx[i] * wx[i] + wy[i] * wy[i] + wz[i] * wz[i]);
        if (w > 1e-6) {
          // Magnus: F ∝ ω × v_rel(balota respecto al aire) = ω × (−u_rel)
          const Sp = Rb * w / ur, CL = Sp / (2.022 * Sp + 0.981);
          const km = 0.5 * E.rho * A * CL * ur / w; // × |u_rel| × (ω̂ × −û) = (ω × −u_rel)/(w)
          fx += km * (wz[i] * ry - wy[i] * rz);
          fy += km * (wx[i] * rz - wz[i] * rx);
          fz += km * (wy[i] * rx - wx[i] * ry);
        }
      }
      fy += -m[i] * E.g + E.rho * V * E.g;                     // peso y empuje
      fx += m[i] * E.tidal[0]; fy += m[i] * E.tidal[1]; fz += m[i] * E.tidal[2]; // marea lunar
      // Coriolis: −2 m Ω × v
      fx += -2 * m[i] * (Oy * vz[i] - Oz * vy[i]);
      fy += -2 * m[i] * (Oz * vx[i] - Ox * vz[i]);
      fz += -2 * m[i] * (Ox * vy[i] - Oy * vx[i]);
      const me = m[i] + mAdd;
      vx[i] += fx / me * dt; vy[i] += fy / me * dt; vz[i] += fz / me * dt;
      x[i] += vx[i] * dt; y[i] += vy[i] * dt; z[i] += vz[i] * dt;
      wx[i] *= spinDecay; wy[i] *= spinDecay; wz[i] *= spinDecay;
    }
    // Pares: gravitación mutua y choques con fricción y giro
    const G = 6.674e-11, D = 2 * Rb, D2 = D * D, R2 = Rb * Rb, Rv2 = Rv * Rv;
    if (vo) nb2.fill(0);
    for (let i = 0; i < N; i++) {
      if (alive[i] !== 1) continue;
      for (let j = i + 1; j < N; j++) {
        if (alive[j] !== 1) continue;
        const dx = x[j] - x[i], dy = y[j] - y[i], dz = z[j] - z[i], d2 = dx * dx + dy * dy + dz * dz;
        if (vo && d2 < Rv2) { nb2[i]++; nb2[j]++; }
        // gravitación mutua: a = G m / d² (sin raíz extra: G m/d³ · Δ)
        const id3 = 1 / (Math.max(d2, D2) * Math.sqrt(Math.max(d2, D2))), gdt = G * id3 * dt;
        vx[i] += gdt * m[j] * dx; vy[i] += gdt * m[j] * dy; vz[i] += gdt * m[j] * dz;
        vx[j] -= gdt * m[i] * dx; vy[j] -= gdt * m[i] * dy; vz[j] -= gdt * m[i] * dz;
        if (d2 >= D2) continue;
        const d = Math.sqrt(d2) || 1e-9, nx = dx / d, ny = dy / d, nz = dz / d;
        const ia = 1 / m[i], ib = 1 / m[j], sw = ia + ib, ov = D - d;
        x[i] -= nx * ov * ia / sw; y[i] -= ny * ov * ia / sw; z[i] -= nz * ov * ia / sw;
        x[j] += nx * ov * ib / sw; y[j] += ny * ov * ib / sw; z[j] += nz * ov * ib / sw;
        const rvx = vx[i] - vx[j], rvy = vy[i] - vy[j], rvz = vz[i] - vz[j];
        const vn = rvx * nx + rvy * ny + rvz * nz;
        if (vn <= 0) continue;
        const e = vn < 0.05 ? 0 : p.e, Jn = (1 + e) * vn / sw;
        // velocidad del punto de contacto: v_rel + R (ω_i + ω_j) × n
        const sx = wx[i] + wx[j], sy = wy[i] + wy[j], sz = wz[i] + wz[j];
        let cx = rvx + Rb * (sy * nz - sz * ny), cy = rvy + Rb * (sz * nx - sx * nz), cz = rvz + Rb * (sx * ny - sy * nx);
        const cn = cx * nx + cy * ny + cz * nz; cx -= cn * nx; cy -= cn * ny; cz -= cn * nz;
        const vt = Math.sqrt(cx * cx + cy * cy + cz * cz);
        let Px = -Jn * nx, Py = -Jn * ny, Pz = -Jn * nz;
        if (vt > 1e-9) {
          const Kt = sw + R2 / I[i] + R2 / I[j], Jt = Math.min(p.mu * Jn, vt / Kt);
          Px -= Jt * cx / vt; Py -= Jt * cy / vt; Pz -= Jt * cz / vt;
        }
        vx[i] += Px * ia; vy[i] += Py * ia; vz[i] += Pz * ia;
        vx[j] -= Px * ib; vy[j] -= Py * ib; vz[j] -= Pz * ib;
        // Δω = R (n × P) / I  (igual signo para ambas)
        const tx = Rb * (ny * Pz - nz * Py), ty = Rb * (nz * Px - nx * Pz), tz = Rb * (nx * Py - ny * Px);
        wx[i] += tx / I[i]; wy[i] += ty / I[i]; wz[i] += tz / I[i];
        wx[j] += tx / I[j]; wy[j] += ty / I[j]; wz[j] += tz / I[j];
      }
    }
    // Paredes, boca del tubo y captura
    const lim = Rc - Rb;
    const wallHit = (i, nx, ny, nz) => {
      const vn = vx[i] * nx + vy[i] * ny + vz[i] * nz;
      if (vn <= 0) return;
      const e = vn < 0.05 ? 0 : p.ew, Jn = (1 + e) * vn * m[i];
      let cx = vx[i] + Rb * (wy[i] * nz - wz[i] * ny), cy = vy[i] + Rb * (wz[i] * nx - wx[i] * nz), cz = vz[i] + Rb * (wx[i] * ny - wy[i] * nx);
      const cn = cx * nx + cy * ny + cz * nz; cx -= cn * nx; cy -= cn * ny; cz -= cn * nz;
      const vt = Math.sqrt(cx * cx + cy * cy + cz * cz);
      let Px = -Jn * nx, Py = -Jn * ny, Pz = -Jn * nz;
      if (vt > 1e-9) { const Kt = 1 / m[i] + R2 / I[i], Jt = Math.min(p.mu * Jn, vt / Kt); Px -= Jt * cx / vt; Py -= Jt * cy / vt; Pz -= Jt * cz / vt; }
      vx[i] += Px / m[i]; vy[i] += Py / m[i]; vz[i] += Pz / m[i];
      wx[i] += Rb * (ny * Pz - nz * Py) / I[i]; wy[i] += Rb * (nz * Px - nx * Pz) / I[i]; wz[i] += Rb * (nx * Py - ny * Px) / I[i];
    };
    for (let i = 0; i < N; i++) {
      if (alive[i] !== 1) continue;
      const rc = Math.sqrt(x[i] * x[i] + z[i] * z[i]);
      const inPipe = rc < tR && y[i] > ym;
      // captura: la balota entra al tubo con la succión abierta y sube una distancia de dos diámetros
      if (inPipe && sOn && y[i] > ym + 4 * Rb && S.t >= S.offUntil) {
        alive[i] = 0; capT[i] = S.t; S.drawn.push({ idx: i, key: keys[i], t: S.t, m: m[i] }); S.offUntil = S.t + p.tGap; continue;
      }
      // pared delgada del tubo (por dentro y por fuera), desde la boca hasta la tapa
      if (y[i] > ym - 0.5 * Rb && rc > 1e-9 && Math.abs(rc - tR) < Rb) {
        const nx = x[i] / rc, nz = z[i] / rc;
        if (rc < tR) { const rr = Math.max(0, tR - Rb); x[i] = nx * rr; z[i] = nz * rr; wallHit(i, nx, 0, nz); }
        else { const rr = tR + Rb; x[i] = nx * rr; z[i] = nz * rr; wallHit(i, -nx, 0, -nz); }
      }
      if (cyl) {
        if (rc > lim) { const nx = x[i] / rc, nz = z[i] / rc; x[i] = nx * lim; z[i] = nz * lim; wallHit(i, nx, 0, nz); }
        if (y[i] < -Hh + Rb) { y[i] = -Hh + Rb; wallHit(i, 0, -1, 0); }
        if (y[i] > Hh - Rb) { y[i] = Hh - Rb; wallHit(i, 0, 1, 0); }
      } else {
        const d = Math.sqrt(x[i] * x[i] + y[i] * y[i] + z[i] * z[i]);
        if (d > lim) { const nx = x[i] / d, ny = y[i] / d, nz = z[i] / d; x[i] = nx * lim; y[i] = ny * lim; z[i] = nz * lim; wallHit(i, nx, ny, nz); }
      }
      // orientación: q̇ = ½ (0, ω) ⊗ q
      const hw = 0.5 * dt, a0 = qw[i], a1 = qx[i], a2 = qy[i], a3 = qz[i];
      const W1 = wx[i], W2 = wy[i], W3 = wz[i];
      let nw = a0 + hw * (-W1 * a1 - W2 * a2 - W3 * a3);
      let n1 = a1 + hw * (W1 * a0 + W2 * a3 - W3 * a2);
      let n2 = a2 + hw * (W2 * a0 + W3 * a1 - W1 * a3);
      let n3 = a3 + hw * (W3 * a0 + W1 * a2 - W2 * a1);
      const qn = Math.sqrt(nw * nw + n1 * n1 + n2 * n2 + n3 * n3); qw[i] = nw / qn; qx[i] = n1 / qn; qy[i] = n2 / qn; qz[i] = n3 / qn;
    }
    if (vo) nb.set(nb2);
    S.t += dt; S.steps++;
    if (S.drawn.length >= stage.draw || S.t > S.tEnd) S.done = true;
  };
  return S;
}

// Corre un sorteo completo de un juego (todas sus etapas) sin dibujar.
export function runDraw(game, paramsByStage, seed) {
  const out = [];
  game.stages.forEach((st, si) => {
    const p = stageParams(paramsByStage[si] || paramsByStage[0] || {}, st);
    const s = createSim(p, st, (seed * 31 + si * 7919) >>> 0);
    while (!s.done) s.step(p.dt);
    const rank = new Array(s.N); s.order.forEach((i, o) => { rank[i] = o; });
    const R = s.rest || { x: Array.from(s.x), y: Array.from(s.y), z: Array.from(s.z) };
    out.push(s.drawn.map(d => ({ key: d.key, t: d.t, load: rank[d.idx], y0: R.y[d.idx], r0: Math.hypot(R.x[d.idx], R.z[d.idx]) })));
    out[out.length - 1].init = { order: s.order.map(i => s.keys[i]), y: R.y.map(v => Math.round(v * 1000)), x: R.x.map(v => Math.round(v * 1000)), z: R.z.map(v => Math.round(v * 1000)) };
  });
  return out;
}

// Dos sorteos idénticos salvo una balota desplazada δ: mide el crecimiento de la separación.
export function sensitivity(game, params, seed, delta) {
  const st = game.stages[0];
  const p = stageParams(params, st);
  const sa = (seed * 31) >>> 0;
  const A = createSim(p, st, sa), B = createSim(Object.assign({}, p, { perturb: delta }), st, sa);
  const pts = []; let next = 0;
  while (!(A.done && B.done)) {
    A.step(p.dt); B.step(p.dt);
    const t = Math.max(A.t, B.t);
    if (t >= next && !A.done && !B.done) {
      let mx = 0;
      for (let i = 0; i < A.N; i++) if (A.alive[i] === 1 && B.alive[i] === 1) { const d = Math.hypot(A.x[i] - B.x[i], A.y[i] - B.y[i], A.z[i] - B.z[i]); if (d > mx) mx = d; }
      pts.push([t, Math.max(mx, 1e-14)]); next += 0.02;
    }
  }
  return { A: A.drawn.map(d => d.key), B: B.drawn.map(d => d.key), tA: A.drawn.map(d => d.t), pts };
}

// Tabla de magnitudes de fuerzas para una balota típica
export function forceTable(params) {
  const p = Object.assign({}, DEFAULT_PARAMS, params), E = environment(p), R = p.Rb, m = p.mass;
  const A = Math.PI * R * R, V = 4 / 3 * Math.PI * R ** 3, u = 10, W = m * E.g;
  const Re = E.rho * u * 2 * R / E.muA, Sp = R * 60 / u, CL = Sp / (2.022 * Sp + 0.981);
  const Om = Math.hypot(...E.Omega);
  return {
    env: E,
    vt: Math.sqrt(2 * (m - E.rho * V) * E.g / (E.rho * 0.45 * A)),
    rows: [
      ['Peso de la balota', W],
      ['Arrastre del aire a 10 m/s', 0.5 * E.rho * dragCoef(Re) * A * u * u],
      ['Efecto Magnus (giro 60 rad/s)', 0.5 * E.rho * A * CL * u * u],
      ['Empuje de Arquímedes', E.rho * V * E.g],
      ['Diferencia de peso por tolerancia (1σ)', W * Math.max(p.massTol, 1e-4) / 100],
      ['Coriolis a 10 m/s', 2 * m * Om * u],
      ['Marea lunar y solar combinadas', m * Math.hypot(...E.tidal)],
      ['Gravedad entre dos balotas en contacto', 6.674e-11 * m * m / (4 * R * R)],
      ['Agitación térmica (browniana) promediada en 1 ms', Math.sqrt(1.380649e-23 * E.Tk * m) / 1e-3],
    ],
  };
}

// Métricas de comportamiento comparables con un video del sorteo real.
// Alturas como fracción de la altura interior (0 = fondo, 1 = tapa o polo superior).
export function behaviorMetrics(params, stage, seeds = [1, 2], window = 8) {
  const acc = { alturaMax: 0, alturaMedia: 0, enAire: 0, primera: 0, entre: 0, nDraw: 0 };
  for (const seed of seeds) {
    const p = stageParams(params, stage);
    const top = chamberTop(p), H = 2 * top;
    // mezcla sin succión para medir la nube
    const S = createSim(Object.assign({}, p, { tMix: 1e6 }), stage, seed);
    const tStart = S.tAir + 1.5, tStop = S.tAir + 1.5 + window;
    const hs = []; let air = 0, n = 0;
    while (S.t < tStop) {
      S.step(p.dt);
      if (S.t < tStart || S.steps % 25) continue;
      for (let i = 0; i < S.N; i++) if (S.alive[i] === 1) { const f = (S.y[i] + top) / H; hs.push(f); n++; if (S.y[i] + top > 3 * p.Rb) air++; }
    }
    hs.sort((a, b) => a - b);
    acc.alturaMax += hs[Math.floor(hs.length * 0.98)] || 0;
    acc.alturaMedia += hs.reduce((a, b) => a + b, 0) / (hs.length || 1);
    acc.enAire += air / (n || 1);
    // tiempos de extracción en un sorteo completo
    const D = createSim(p, stage, seed); while (!D.done) D.step(p.dt);
    if (D.drawn.length) {
      acc.primera += D.drawn[0].t - D.tAir;
      const g = D.drawn.slice(1).map((d, i) => d.t - D.drawn[i].t); acc.entre += g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0; acc.nDraw++;
    }
  }
  const k = seeds.length;
  return { alturaMax: acc.alturaMax / k, alturaMedia: acc.alturaMedia / k, enAire: acc.enAire / k, primera: acc.nDraw ? acc.primera / acc.nDraw : null, entre: acc.nDraw ? acc.entre / acc.nDraw : null };
}

// Ajusta soplador, turbulencia y recirculación para acercar la simulación a lo observado en video.
// obs: {alturaMax, alturaMedia, enAire} en fracción (0–1); primera y entre en segundos (opcionales).
export function fitBehavior(params, stage, obs, onProg = () => { }) {
  const keys = [['jetU', 5, 26], ['jetD', 0.06, 0.38], ['ti', 0.1, 0.8], ['U', 0, 8]];
  let cur = Object.assign({}, params), evals = 0;
  const cost = (m) => {
    let c = 0;
    if (obs.alturaMax != null) c += 3 * (m.alturaMax - obs.alturaMax) ** 2;
    if (obs.alturaMedia != null) c += 3 * (m.alturaMedia - obs.alturaMedia) ** 2;
    if (obs.enAire != null) c += 2 * (m.enAire - obs.enAire) ** 2;
    return c;
  };
  const evalP = (pp) => { evals++; const m = behaviorMetrics(pp, stage, [11, 12], 5); onProg({ evals, pp, m }); return { m, c: cost(m) }; };
  let best = evalP(cur);
  let steps = { jetU: 3, jetD: 0.08, ti: 0.12, U: 1.5 };
  for (let round = 0; round < 3; round++) {
    for (const [k, lo, hi] of keys) {
      let pick = null;
      for (const dir of [1, -1]) {
        const v = Math.min(hi, Math.max(lo, cur[k] + dir * steps[k]));
        if (v === cur[k]) continue;
        const cand = Object.assign({}, cur, { [k]: +v.toFixed(3) }), r = evalP(cand);
        if (r.c < best.c && (!pick || r.c < pick.r.c)) pick = { r, cand };
      }
      if (pick) { best = pick.r; cur = pick.cand; }
    }
    for (const k in steps) steps[k] /= 2;
  }
  // tiempos: se trasladan directamente a la mezcla previa y a la pausa entre balotas
  const out = { jetU: cur.jetU, jetD: cur.jetD, ti: cur.ti, U: cur.U };
  if (obs.primera != null && best.m.primera != null) out.tMix = Math.max(1, +(cur.tMix + (obs.primera - best.m.primera)).toFixed(1));
  if (obs.entre != null && best.m.entre != null) out.tGap = Math.max(0.5, +(cur.tGap + (obs.entre - best.m.entre)).toFixed(1));
  return { cambios: out, simulado: best.m, error: best.c, evaluaciones: evals };
}
