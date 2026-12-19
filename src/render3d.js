// Escena 3D de la máquina de sorteo: globo de acrílico, soplador, tubo de extracción, riel de resultados y partículas de aire.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { airVelocity, mouthY } from './core/physics3d.js';

const texCache = new Map();
function ballTexture(hex, text, label) {
  const id = hex + text + label;
  if (texCache.has(id)) return texCache.get(id);
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 512, 256);
  // leve degradado de fabricación para que el giro sea visible
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, 'rgba(255,255,255,0.08)'); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.10)');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  g.fillStyle = text; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 96px "IBM Plex Mono", "Consolas", monospace';
  for (const u of [128, 384]) { g.save(); g.translate(u, 132); g.scale(0.62, 1); g.fillText(label, 0, 0); g.restore(); }
  // subrayado bajo 6 y 9 para distinguirlos
  if (label === '6' || label === '9') { g.fillRect(128 - 22, 180, 44, 7); g.fillRect(384 - 22, 180, 44, 7); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  texCache.set(id, t); return t;
}

export class Machine3D {
  constructor(host) {
    this.host = host;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(r.domElement);
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color('#10151d'); s.fog = new THREE.Fog('#10151d', 2.2, 5);
    const pm = new THREE.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.01, 20);
    this.camera.position.set(0.12, 0.18, 1.45);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(0.12, 0.0, 0); this.controls.enableDamping = true; this.controls.minDistance = 0.35; this.controls.maxDistance = 3.5;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    s.add(new THREE.HemisphereLight('#dfe8ff', '#1b1f27', 0.55));
    const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(0.8, 1.6, 1.0); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = -0.8; sc.right = 0.8; sc.top = 0.8; sc.bottom = -0.8; sc.near = 0.2; sc.far = 4; key.shadow.bias = -0.0004;
    s.add(key);
    const rim = new THREE.SpotLight('#7fb6ff', 6, 4, 0.6, 0.6); rim.position.set(-1.2, 0.9, -0.8); s.add(rim);
    this.ballGeo = new THREE.SphereGeometry(1, 40, 28);
    this.balls = []; this.rail = []; this.railNext = 0; this.capturedSeen = 0;
    this.showAir = true;
    this.buildMachine({ chamber: 'cilindro', Rc: 0.20, Hc: 0.60, Rb: 0.02, tubeR: 0.05, tubeDepth: 0.67, jetD: 0.30 });
    this.buildParticles();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
  }

  geomKey(p) { return [p.chamber, p.Rc, p.Hc, p.tubeR, p.tubeDepth].join('|'); }
  buildMachine(p) {
    if (this.machine) { this.scene.remove(this.machine); }
    const { Rc, Rb, tubeR } = p, cyl = p.chamber === 'cilindro', Hc = p.Hc;
    this.geo = { cyl, Rc, Hc, Rb, tubeR }; this.Rc = Rc; this.Rb = Rb; this.tubeR = tubeR; this.key = this.geomKey(p);
    const top = cyl ? Hc / 2 : Rc, bot = -top; this.top = top;
    const m = this.machine = new THREE.Group();
    const chrome = new THREE.MeshStandardMaterial({ color: '#c9d1dc', metalness: 1, roughness: 0.18 });
    const dark = new THREE.MeshStandardMaterial({ color: '#232a35', metalness: 0.4, roughness: 0.55 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0, roughness: 0.03, transmission: 1, thickness: 0.006, ior: 1.49, transparent: true, depthWrite: false, specularIntensity: 1, envMapIntensity: 1.2 });
    if (cyl) {
      // cilindro de acrílico con aros cromados, tapa transparente y fondo perforado del soplador
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(Rc + 0.004, Rc + 0.004, Hc, 96, 1, true), glass); wall.renderOrder = 2; m.add(wall);
      const lid = new THREE.Mesh(new THREE.CircleGeometry(Rc + 0.004, 64), glass); lid.rotation.x = -Math.PI / 2; lid.position.y = top; lid.renderOrder = 2; m.add(lid);
      const plate = new THREE.Mesh(new THREE.CircleGeometry(Rc + 0.004, 64), new THREE.MeshStandardMaterial({ color: '#3a4352', metalness: 0.7, roughness: 0.35 })); plate.rotation.x = -Math.PI / 2; plate.position.y = bot - 0.001; plate.receiveShadow = true; m.add(plate);
      const grid = new THREE.Mesh(new THREE.RingGeometry(0.01, Math.min(Rc - 0.01, (p.jetD || 0.3) / 2), 48), new THREE.MeshStandardMaterial({ color: '#0e1218', roughness: 0.9 })); grid.rotation.x = -Math.PI / 2; grid.position.y = bot; m.add(grid);
      for (const yy of [top, bot, top - Hc / 3, bot + Hc / 3]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(Rc + 0.008, yy === top || yy === bot ? 0.009 : 0.004, 16, 120), chrome); ring.rotation.x = Math.PI / 2; ring.position.y = yy; ring.castShadow = true; m.add(ring); }
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; const post = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, Hc + 0.03, 12), chrome); post.position.set(Math.cos(a) * (Rc + 0.02), 0, Math.sin(a) * (Rc + 0.02)); post.castShadow = true; m.add(post); }
    } else {
      const globe = new THREE.Mesh(new THREE.SphereGeometry(Rc + 0.004, 96, 64), glass); globe.renderOrder = 2; m.add(globe);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(Rc + 0.006, 0.007, 16, 120), chrome); ring.rotation.x = Math.PI / 2; ring.castShadow = true; m.add(ring);
    }
    // soplador y pedestal
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.05, 48), chrome); neck.position.y = bot - 0.02; m.add(neck);
    const blower = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.16, 48), dark); blower.position.y = bot - 0.125; blower.castShadow = true; m.add(blower);
    const grille = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.004, 8, 64), chrome); grille.rotation.x = Math.PI / 2; grille.position.y = bot - 0.06; m.add(grille);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.05, 64), dark); base.position.y = bot - 0.23; base.castShadow = true; base.receiveShadow = true; m.add(base);
    this.floorY = bot - 0.255;
    // tubo de extracción curvo hacia el riel
    // el tubo de succión entra por la tapa y baja dentro de la cámara hasta su boca
    const ym = mouthY(p), up = top + 0.12;
    const curve = this.tubeCurve = new THREE.CurvePath();
    curve.add(new THREE.LineCurve3(new THREE.Vector3(0, ym, 0), new THREE.Vector3(0, up, 0)));
    curve.add(new THREE.CatmullRomCurve3([new THREE.Vector3(0, up, 0), new THREE.Vector3(0.05, up + 0.1, 0), new THREE.Vector3(0.2, up + 0.1, 0),
      new THREE.Vector3(0.36, up - 0.02, 0), new THREE.Vector3(0.43, top - 0.15, 0), new THREE.Vector3(0.44, -0.12, 0.01), new THREE.Vector3(0.44, -0.16, 0.03)]));
    // tramo interior del tubo: acrílico esmerilado para que se vea dentro de la cámara transparente
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(tubeR + 0.002, tubeR + 0.002, top - ym, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.32, roughness: 0.2, metalness: 0, side: THREE.DoubleSide, depthWrite: false }));
    inner.position.y = (top + ym) / 2; m.add(inner);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(tubeR + 0.002, 0.004, 12, 64), chrome); lip.rotation.x = Math.PI / 2; lip.position.y = ym; m.add(lip);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(tubeR + 0.012, tubeR + 0.012, 0.02, 48), chrome); collar.position.y = top + 0.008; m.add(collar);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, tubeR + 0.002, 28, false), glass); tube.renderOrder = 3; m.add(tube);
    const valve = this.valve = new THREE.Mesh(new THREE.CylinderGeometry(tubeR + 0.006, tubeR + 0.006, 0.012, 32), new THREE.MeshStandardMaterial({ color: '#d0543a', metalness: 0.5, roughness: 0.3, emissive: '#000000' }));
    valve.position.set(0, top + 0.07, 0); m.add(valve);
    // riel de resultados
    const railLen = 0.62;
    this.railStart = new THREE.Vector3(0.44, -0.18, 0.04); this.railDir = new THREE.Vector3(0, -0.02, 1).normalize();
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, railLen), chrome);
    rail.position.copy(this.railStart).addScaledVector(this.railDir, railLen / 2).add(new THREE.Vector3(0, -Rb - 0.008, 0));
    rail.rotation.x = Math.atan2(0.02, 1); rail.receiveShadow = true; m.add(rail);
    for (const side of [-1, 1]) { const lip = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.02, railLen), chrome); lip.position.copy(rail.position).add(new THREE.Vector3(side * 0.025, 0.012, 0)); lip.rotation.x = rail.rotation.x; m.add(lip); }
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, -this.floorY - 0.2, 12), chrome); leg.position.set(0.44, (this.floorY - 0.2) / 2, 0.3); m.add(leg);
    // suelo
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 64), new THREE.MeshStandardMaterial({ color: '#1a212b', roughness: 0.85, metalness: 0.1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = this.floorY; floor.receiveShadow = true; m.add(floor);
    this.scene.add(m);
  }

  buildParticles() {
    const N = this.pN = 1400;
    const geo = new THREE.BufferGeometry(); this.pPos = new Float32Array(N * 3); this.pAge = new Float32Array(N);
    for (let i = 0; i < N; i++) this.respawn(i, true);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#9fd3ff', size: 0.0035, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.points);
  }
  respawn(i, anywhere) {
    const Rc = this.Rc, top = this.top || Rc, a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * (anywhere ? Rc * 0.8 : 0.05);
    this.pPos[i * 3] = rr * Math.cos(a); this.pPos[i * 3 + 2] = rr * Math.sin(a);
    this.pPos[i * 3 + 1] = anywhere ? (Math.random() * 2 - 1) * Math.min(Rc, top) * 0.8 : -top + 0.02;
    this.pAge[i] = anywhere ? Math.random() * 3 : 0;
  }

  // Asigna la etapa (conjunto de balotas) y la simulación a dibujar
  setStage(stage, sim, keepRail) {
    for (const b of this.balls) this.scene.remove(b);
    if (!keepRail) { for (const b of this.rail) this.scene.remove(b.mesh); this.rail = []; this.railNext = 0; }
    else this.railNext += 1; // hueco entre etapas
    const p = sim.p;
    if (this.geomKey(p) !== this.key) this.buildMachine(p);
    this.balls = stage.balls.map(b => {
      const mat = new THREE.MeshPhysicalMaterial({ map: ballTexture(b.hex, b.text, b.label), roughness: 0.32, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.15 });
      const mesh = new THREE.Mesh(this.ballGeo, mat); mesh.scale.setScalar(p.Rb); mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh); return mesh;
    });
    this.sim = sim; this.capturedSeen = 0; this.flying = [];
  }

  update(dtFrame) {
    const sim = this.sim; if (!sim) return;
    const N = sim.N;
    for (let i = 0; i < N; i++) {
      const mesh = this.balls[i]; const st = sim.alive[i];
      if (st === 1) { mesh.visible = true; mesh.position.set(sim.x[i], sim.y[i], sim.z[i]); mesh.quaternion.set(sim.qx[i], sim.qy[i], sim.qz[i], sim.qw[i]); }
      else if (st === 2) { mesh.visible = false; }
    }
    // nuevas capturas: viajan por el tubo hasta el riel
    while (this.capturedSeen < sim.drawn.length) {
      const d = sim.drawn[this.capturedSeen++]; const mesh = this.balls[d.idx];
      this.flying.push({ mesh, u: 0, slot: this.railNext++ });
    }
    const L = this.tubeCurve.getLength();
    this.flying = this.flying.filter(f => {
      f.u += dtFrame * 0.9 / L * Math.max(0.25, Math.min(4, this.speed || 1));
      if (f.u < 1) { f.mesh.position.copy(this.tubeCurve.getPointAt(Math.min(1, f.u))); f.mesh.rotateX(0.25); return true; }
      f.mesh.position.copy(this.railStart).addScaledVector(this.railDir, 0.04 + f.slot * (2 * this.Rb + 0.006));
      f.mesh.quaternion.identity(); // con orientación identidad el número mira hacia +z (la cámara)
      this.rail.push({ mesh: f.mesh }); this.balls = this.balls.map(b => b === f.mesh ? new THREE.Object3D() : b); return false;
    });
    // válvula
    const fl = sim.flags(); this.valve.material.emissive.set(fl[1] ? '#2a8a4a' : '#000000'); this.valve.material.color.set(fl[1] ? '#3fbf6a' : '#d0543a');
    // partículas de aire
    this.points.visible = this.showAir && fl[0];
    if (this.points.visible) {
      const u = [0, 0, 0], P = this.pPos, Rc = this.Rc, dt = Math.min(0.04, dtFrame) * 0.35 * (this.speed || 1);
      for (let i = 0; i < this.pN; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        airVelocity(sim.p, x, y, z, true, fl[1], u);
        P[i * 3] = x + (u[0] + (Math.random() - 0.5) * 1.2) * dt; P[i * 3 + 1] = y + (u[1] + (Math.random() - 0.5) * 1.2) * dt; P[i * 3 + 2] = z + (u[2] + (Math.random() - 0.5) * 1.2) * dt;
        this.pAge[i] += dt;
        const r2 = P[i * 3] ** 2 + P[i * 3 + 1] ** 2 + P[i * 3 + 2] ** 2;
        const out = this.geo.cyl ? (P[i * 3] ** 2 + P[i * 3 + 2] ** 2 > (Rc - 0.004) ** 2 || Math.abs(P[i * 3 + 1]) > this.top - 0.004) : r2 > (Rc - 0.004) ** 2;
        if (out || this.pAge[i] > 4) this.respawn(i, false);
      }
      this.points.geometry.attributes.position.needsUpdate = true;
    }
  }

  view(name) {
    const c = this.camera, t = this.controls.target;
    if (name === 'frente') { c.position.set(0.12, 0.18, 1.45); t.set(0.12, 0, 0); }
    if (name === 'arriba') { c.position.set(0.05, 1.5, 0.35); t.set(0.05, 0, 0); }
    if (name === 'tubo') { c.position.set(0.55, 0.45, 0.6); t.set(0.1, 0.25, 0); }
    if (name === 'riel') { c.position.set(0.95, 0.05, 0.55); t.set(0.44, -0.18, 0.3); }
  }
  render() { this.controls.update(); this.renderer.render(this.scene, this.camera); }
  resize() {
    const w = this.host.clientWidth || 800, h = this.host.clientHeight || 600;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
}
