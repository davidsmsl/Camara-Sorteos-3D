// Definición de juegos. Cada juego tiene una o más "etapas" (máquinas): cada una extrae k balotas de un conjunto.
// key = identificador entero de la balota dentro de su etapa (0..n-1).

export const COLORLOTO_COLORS = [
  { name: 'Amarillo', hex: '#F3C316', text: '#1B1B1B' },
  { name: 'Azul', hex: '#1E5BD0', text: '#FFFFFF' },
  { name: 'Rojo', hex: '#D4262F', text: '#FFFFFF' },
  { name: 'Verde', hex: '#1C9A4A', text: '#FFFFFF' },
  { name: 'Blanco', hex: '#F2F2EE', text: '#1B1B1B' },
  { name: 'Negro', hex: '#1A1A1F', text: '#FFFFFF' },
];

// Geometría por defecto de cada máquina. Los fabricantes no publican las medidas: son valores típicos de
// máquinas neumáticas con balotas de 40 mm y se ajustan en la app (panel Cámara).
// tubeDepth: hasta dónde baja el tubo de succión desde la tapa (fracción de la altura interior).
// Cilindros: entre 60 % y 75 %; esfera de la Superbalota: entre 50 % y 65 %.
export const CYLINDER = { chamber: 'cilindro', Rc: 0.20, Hc: 0.60, tubeDepth: 0.67 };
export const SPHERE = { chamber: 'esfera', Rc: 0.20, tubeDepth: 0.57 };

function numericStage(id, label, n, draw, hex, text, machine) {
  const balls = [];
  for (let i = 1; i <= n; i++) balls.push({ key: i - 1, label: String(i), num: i, color: -1, hex, text, name: String(i) });
  return { id, label, balls, draw, machine };
}

function colorlotoStage() {
  const balls = [];
  COLORLOTO_COLORS.forEach((c, ci) => {
    for (let n = 1; n <= 7; n++) balls.push({ key: ci * 7 + n - 1, label: String(n), num: n, color: ci, hex: c.hex, text: c.text, name: `${n} ${c.name}` });
  });
  return { id: 'main', label: 'ColorLoto', balls, draw: 6, machine: CYLINDER };
}

export const GAMES = {
  colorloto: {
    id: 'colorloto', name: 'ColorLoto',
    rules: '6 balotas de 42 (6 colores × números 1–7). Gana quien acierta color y número de las 6, en cualquier orden.',
    days: 'Lunes y jueves, 10:00 p. m.',
    stages: [colorlotoStage()],
  },
  baloto: {
    id: 'baloto', name: 'Baloto',
    rules: '5 números de 1 a 43 y una Superbalota de 1 a 16, en máquinas separadas.',
    days: 'Lunes, miércoles y sábado, 11:00 p. m.',
    stages: [numericStage('main', 'Números', 43, 5, '#F2C31B', '#14213A', CYLINDER), numericStage('super', 'Superbalota', 16, 1, '#C8202B', '#FFFFFF', SPHERE)],
  },
  revancha: {
    id: 'revancha', name: 'Baloto Revancha',
    rules: 'Sorteo independiente con la misma mecánica de Baloto: 5 de 43 + Superbalota de 1 a 16.',
    days: 'Lunes, miércoles y sábado, 11:00 p. m.',
    stages: [numericStage('main', 'Números', 43, 5, '#F2C31B', '#14213A', CYLINDER), numericStage('super', 'Superbalota', 16, 1, '#C8202B', '#FFFFFF', SPHERE)],
  },
  miloto: {
    id: 'miloto', name: 'MiLoto',
    rules: '5 números de 1 a 39, sin Superbalota. Cuatro sorteos por semana.',
    days: 'Cuatro sorteos semanales',
    stages: [numericStage('main', 'Números', 39, 5, '#2E7BE0', '#FFFFFF', CYLINDER)],
  },
};

export const GAME_IDS = Object.keys(GAMES);

// Combinaciones posibles por juego (para el premio mayor)
function comb(n, k) { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); }
export function jackpotOdds(game) {
  return game.stages.reduce((acc, s) => acc * comb(s.balls.length, s.draw), 1);
}
export { comb };

// Etiqueta legible de una balota por clave
export function ballName(game, stageIdx, key) {
  const b = game.stages[stageIdx].balls[key];
  return b ? b.name : '?';
}

// Interpreta texto libre de un sorteo. Devuelve {stages:[[keys],[keys]]} o null.
const CMAP = { amarillo: 0, am: 0, azul: 1, az: 1, rojo: 2, ro: 2, verde: 3, ve: 3, blanco: 4, bl: 4, negro: 5, ne: 5 };
export function parseDrawLine(game, line) {
  if (game.id === 'colorloto') {
    const re = /(\d)\s*[\(\-:]?\s*(amarillo|azul|rojo|verde|blanco|negro|am|az|ro|ve|bl|ne)\b|\b(amarillo|azul|rojo|verde|blanco|negro|am|az|ro|ve|bl|ne)\s*[\-:]?\s*(\d)/gi;
    const keys = []; let m;
    while ((m = re.exec(line))) { const n = +(m[1] || m[4]); const c = CMAP[(m[2] || m[3]).toLowerCase()]; if (n >= 1 && n <= 7) keys.push(c * 7 + n - 1); }
    if (keys.length === 6 && new Set(keys).size === 6) return { stages: [keys] };
    return null;
  }
  // numérico: toma todos los enteros de la línea, ignorando fechas tipo 2026-10-20 o 20/10/2026
  const clean = line.replace(/\b\d{4}[-\/]\d{1,2}[-\/]\d{1,2}\b/g, ' ').replace(/\b\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}\b/g, ' ');
  const nums = (clean.match(/\d+/g) || []).map(Number);
  const s0 = game.stages[0];
  const need = game.stages.reduce((a, s) => a + s.draw, 0);
  if (nums.length < need) return null;
  const take = nums.slice(nums.length - need); // los últimos números de la línea (permite un nº de sorteo al inicio)
  const main = take.slice(0, s0.draw);
  if (main.some(n => n < 1 || n > s0.balls.length) || new Set(main).size !== main.length) return null;
  const stages = [main.map(n => n - 1)];
  if (game.stages[1]) {
    const sup = take.slice(s0.draw);
    if (sup.some(n => n < 1 || n > game.stages[1].balls.length)) return null;
    stages.push(sup.map(n => n - 1));
  }
  return { stages };
}

export function extractDate(line) {
  let m = line.match(/\b(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})\b/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = line.match(/\b(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})\b/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
