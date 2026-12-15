// Portal de salida: una espiral de magia que flota sobre la casilla y, en su
// centro, una vista del lugar al que lleva (prado, mina, castillo nevado,
// volcán, playa) según el bioma de la parcela: una ilustración de
// public/portals/, con una versión pintada en canvas de reserva.
import * as THREE from 'three';
import type { Biome } from '@dungeon/shared';

/** Colores del portal según el bioma al que lleva. */
export interface PortalPalette {
  /** Borde interior de la espiral, casi blanco. */
  core: string;
  /** Brazos de la espiral, el anillo del suelo y la luz. */
  edge: string;
  /** Chispas que la espiral absorbe hacia el centro. */
  mote: string;
}

export const PORTAL_PALETTES: Record<Biome, PortalPalette> = {
  MOUNTAIN: { core: '#fff1d6', edge: '#d9a04a', mote: '#ffd98a' },
  FOREST: { core: '#efffd9', edge: '#5fc24f', mote: '#b8f080' },
  SNOW: { core: '#ffffff', edge: '#7fc4ff', mote: '#e6f5ff' },
  VOLCANIC: { core: '#fff1b8', edge: '#ff5a1f', mote: '#ffb347' },
  COAST: { core: '#effcff', edge: '#2fb6d9', mote: '#bff3ff' },
};

/**
 * Proporciones del portal respecto al lado de la espiral: el hueco donde se
 * ve el destino y el tamaño de la vista (algo mayor que el hueco, para que su
 * borde difuminado quede bajo los brazos).
 */
export const PORTAL_HOLE = 0.32;
export const PORTAL_VIEW = 0.72;

const SIZE = 256;
const C = SIZE / 2;

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Aleatorio determinista: la misma vista en cada partida. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Espiral de magia (256x256) con el centro vacío: brazos que nacen del borde
 * del hueco y se abren hacia fuera, chispas y un halo. `dir` invierte el
 * sentido de los brazos para la segunda capa, que gira al revés.
 */
export function portalSpiralTexture(p: PortalPalette, dir: 1 | -1, seed: number): THREE.CanvasTexture {
  const [c, g] = canvas();
  const hole = PORTAL_HOLE * SIZE;
  const halo = g.createRadialGradient(C, C, hole * 0.9, C, C, C);
  halo.addColorStop(0, `${p.core}00`);
  halo.addColorStop(0.06, `${p.core}ee`);
  halo.addColorStop(0.18, `${p.edge}aa`);
  halo.addColorStop(0.55, `${p.edge}33`);
  halo.addColorStop(1, `${p.edge}00`);
  g.fillStyle = halo;
  g.beginPath();
  g.arc(C, C, C, 0, Math.PI * 2);
  g.arc(C, C, hole * 0.9, 0, Math.PI * 2, true);
  g.fill();

  g.lineCap = 'round';
  const arms = 7;
  for (let arm = 0; arm < arms; arm++) {
    let prev: [number, number] | null = null;
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const a = arm * ((Math.PI * 2) / arms) + dir * t * Math.PI * 1.15;
      const r = hole + t * (C - hole - 6);
      const pt: [number, number] = [C + Math.cos(a) * r, C + Math.sin(a) * r];
      if (prev) {
        g.strokeStyle = t < 0.25 ? p.core : p.edge;
        g.globalAlpha = 0.95 * (1 - t) ** 1.2;
        g.lineWidth = 7 * (1 - t) + 1;
        g.beginPath();
        g.moveTo(prev[0], prev[1]);
        g.lineTo(pt[0], pt[1]);
        g.stroke();
      }
      prev = pt;
    }
  }
  // Chispas sueltas entre los brazos.
  const rand = rng(seed);
  g.fillStyle = p.core;
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2;
    const r = hole + 4 + rand() * (C - hole - 12);
    g.globalAlpha = 0.4 + rand() * 0.6 * (1 - (r - hole) / (C - hole));
    g.beginPath();
    g.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 0.8 + rand() * 1.6, 0, Math.PI * 2);
    g.fill();
  }
  // Borde del hueco, el más brillante.
  g.globalAlpha = 1;
  for (const [w, color, alpha] of [[9, p.edge, 0.6], [3.5, p.core, 1]] as const) {
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.arc(C, C, hole + 1, 0, Math.PI * 2);
    g.stroke();
  }
  g.globalAlpha = 1;
  return tex(c);
}

// ------------------------------------------------------------ vistas de destino

type Ctx = CanvasRenderingContext2D;

function sky(g: Ctx, top: string, bottom: string, horizon: number): void {
  const grd = g.createLinearGradient(0, 0, 0, horizon);
  grd.addColorStop(0, top);
  grd.addColorStop(1, bottom);
  g.fillStyle = grd;
  g.fillRect(0, 0, SIZE, SIZE);
}

function sun(g: Ctx, x: number, y: number, r: number, color: string, halo: string): void {
  const grd = g.createRadialGradient(x, y, r * 0.6, x, y, r * 3.2);
  grd.addColorStop(0, halo);
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function cloud(g: Ctx, x: number, y: number, s: number, color = 'rgba(255,255,255,0.9)'): void {
  g.fillStyle = color;
  for (const [dx, dy, r] of [[-14, 2, 9], [-4, -4, 12], [9, -1, 10], [18, 3, 7], [2, 4, 10]] as const) {
    g.beginPath();
    g.ellipse(x + dx * s, y + dy * s, r * s * 1.3, r * s, 0, 0, Math.PI * 2);
    g.fill();
  }
}

/** Una línea de colinas o montañas suaves, rellena hasta abajo. */
function hills(g: Ctx, base: number, amp: number, fill: string | CanvasGradient, rand: () => number, freq = 1): void {
  const k1 = rand() * 6;
  const k2 = rand() * 6;
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, SIZE);
  for (let x = 0; x <= SIZE; x += 4) {
    const y = base - amp * (0.6 * Math.sin((x / SIZE) * Math.PI * 2 * freq + k1) + 0.4 * Math.sin((x / SIZE) * Math.PI * 5 * freq + k2));
    g.lineTo(x, y);
  }
  g.lineTo(SIZE, SIZE);
  g.closePath();
  g.fill();
}

/** Picos dentados con nieve en la cima. */
function peaks(g: Ctx, base: number, pts: [number, number][], rock: string, snow: string | null): void {
  g.fillStyle = rock;
  g.beginPath();
  g.moveTo(0, base);
  for (const [x, y] of pts) g.lineTo(x, y);
  g.lineTo(SIZE, base);
  g.lineTo(SIZE, SIZE);
  g.lineTo(0, SIZE);
  g.closePath();
  g.fill();
  if (!snow) return;
  g.fillStyle = snow;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i] as [number, number];
    const [lx, ly] = pts[i - 1] as [number, number];
    const [rx, ry] = pts[i + 1] as [number, number];
    if (py > ly || py > ry) continue;
    const f = 0.3;
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px + (lx - px) * f, py + (ly - py) * f);
    g.lineTo(px + (lx - px) * f * 0.5, py + (ly - py) * f * 0.75);
    g.lineTo(px + (rx - px) * f * 0.6, py + (ry - py) * f * 0.8);
    g.lineTo(px + (rx - px) * f, py + (ry - py) * f);
    g.closePath();
    g.fill();
  }
}

function pine(g: Ctx, x: number, y: number, h: number, color: string, snow: string | null = null): void {
  g.fillStyle = '#3b2a1c';
  g.fillRect(x - h * 0.04, y - h * 0.15, h * 0.08, h * 0.15);
  for (let i = 0; i < 3; i++) {
    const top = y - h + i * h * 0.22;
    const w = h * (0.22 + i * 0.1);
    const bot = top + h * 0.42;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x - w, bot);
    g.lineTo(x + w, bot);
    g.closePath();
    g.fill();
    if (snow) {
      g.fillStyle = snow;
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x - w * 0.45, top + h * 0.19);
      g.lineTo(x + w * 0.45, top + h * 0.19);
      g.closePath();
      g.fill();
    }
  }
}

function roundTree(g: Ctx, x: number, y: number, r: number, leaf: string, light: string): void {
  g.fillStyle = '#4a3220';
  g.fillRect(x - r * 0.15, y - r * 0.6, r * 0.3, r * 0.9);
  g.fillStyle = leaf;
  g.beginPath();
  g.arc(x, y - r, r, 0, Math.PI * 2);
  g.arc(x - r * 0.6, y - r * 0.7, r * 0.7, 0, Math.PI * 2);
  g.arc(x + r * 0.6, y - r * 0.7, r * 0.7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = light;
  g.beginPath();
  g.arc(x - r * 0.3, y - r * 1.3, r * 0.4, 0, Math.PI * 2);
  g.fill();
}

/** Prado: cielo azul, colinas, una arboleda y flores junto a un camino. */
function meadow(g: Ctx): void {
  const rand = rng(11);
  sky(g, '#4f9de6', '#d4ecff', 150);
  sun(g, 186, 58, 13, '#fff7c2', 'rgba(255,240,170,0.75)');
  cloud(g, 70, 62, 1.1);
  cloud(g, 150, 92, 0.7);
  hills(g, 150, 10, '#8cc46f', rand, 0.8);
  for (let x = -6; x < SIZE + 10; x += 9 + rand() * 7) {
    if (rand() < 0.3) pine(g, x, 168 + rand() * 4, 26 + rand() * 10, '#285c2e');
    else roundTree(g, x, 170 + rand() * 4, 9 + rand() * 5, '#2f6f2f', '#4b8f3c');
  }
  const meadowGrd = g.createLinearGradient(0, 168, 0, SIZE);
  meadowGrd.addColorStop(0, '#79c34e');
  meadowGrd.addColorStop(1, '#3f8f2e');
  hills(g, 178, 6, meadowGrd, rand, 0.6);
  // Camino de tierra hacia la arboleda.
  g.fillStyle = '#d9c08a';
  g.beginPath();
  g.moveTo(104, SIZE);
  g.bezierCurveTo(118, 220, 150, 200, 136, 176);
  g.lineTo(142, 176);
  g.bezierCurveTo(162, 202, 140, 226, 156, SIZE);
  g.closePath();
  g.fill();
  const flowers = ['#ffffff', '#ffd84a', '#ff6fa8', '#b48cff', '#ff8a3d'];
  for (let i = 0; i < 90; i++) {
    const y = 182 + rand() * 74;
    g.fillStyle = flowers[Math.floor(rand() * flowers.length)] as string;
    g.beginPath();
    g.arc(rand() * SIZE, y, 1 + (y - 182) / 40, 0, Math.PI * 2);
    g.fill();
  }
}

/** Mina enana: montañas al atardecer y una bocamina con vigas y raíles. */
function mine(g: Ctx): void {
  const rand = rng(23);
  sky(g, '#34405f', '#e9a46a', 140);
  sun(g, 70, 118, 10, '#ffd8a0', 'rgba(255,190,120,0.6)');
  peaks(g, 150, [[0, 120], [30, 92], [58, 118], [92, 70], [124, 110], [160, 64], [200, 104], [232, 84], [256, 112]], '#6c7390', '#eef1f8');
  peaks(g, 175, [[0, 150], [40, 132], [80, 148], [128, 112], [176, 144], [220, 128], [256, 150]], '#5b5048', null);
  // Ladera de roca y la bocamina.
  const rock = g.createLinearGradient(0, 130, 0, SIZE);
  rock.addColorStop(0, '#6a5c50');
  rock.addColorStop(1, '#3e342c');
  g.fillStyle = rock;
  g.beginPath();
  g.moveTo(0, 170);
  g.quadraticCurveTo(128, 112, SIZE, 170);
  g.lineTo(SIZE, SIZE);
  g.lineTo(0, SIZE);
  g.closePath();
  g.fill();
  for (let i = 0; i < 30; i++) {
    g.fillStyle = rand() < 0.5 ? '#7a6a5c' : '#2f2720';
    g.beginPath();
    g.ellipse(rand() * SIZE, 150 + rand() * 100, 3 + rand() * 6, 2 + rand() * 3, 0, 0, Math.PI * 2);
    g.fill();
  }
  const mx = 128;
  const top = 150;
  const bottom = 214;
  g.fillStyle = '#0e0a07';
  g.beginPath();
  g.moveTo(mx - 28, bottom);
  g.lineTo(mx - 28, top + 16);
  g.quadraticCurveTo(mx, top - 6, mx + 28, top + 16);
  g.lineTo(mx + 28, bottom);
  g.closePath();
  g.fill();
  // Luz de farol al fondo.
  const lamp = g.createRadialGradient(mx + 4, top + 34, 1, mx + 4, top + 34, 22);
  lamp.addColorStop(0, 'rgba(255,210,120,0.9)');
  lamp.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = lamp;
  g.fillRect(mx - 26, top + 8, 52, 50);
  g.fillStyle = '#7a4f2a';
  g.fillRect(mx - 34, top + 8, 8, bottom - top - 8);
  g.fillRect(mx + 26, top + 8, 8, bottom - top - 8);
  g.fillRect(mx - 40, top + 2, 80, 9);
  g.fillStyle = '#5a3a1e';
  g.fillRect(mx - 40, top + 9, 80, 2);
  // Raíles que salen de la mina.
  g.strokeStyle = '#4a3220';
  g.lineWidth = 3;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const y = bottom - 2 + t * 42;
    const w = 12 + t * 34;
    g.beginPath();
    g.moveTo(mx - w, y);
    g.lineTo(mx + w, y);
    g.stroke();
  }
  g.strokeStyle = '#a7a9b0';
  g.lineWidth = 2;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(mx + s * 9, bottom - 2);
    g.lineTo(mx + s * 34, SIZE);
    g.stroke();
  }
}

/** Castillo en tierras nevadas: torres con tejados cónicos y ventanas encendidas. */
function castle(g: Ctx): void {
  const rand = rng(37);
  sky(g, '#7d9fca', '#eef4fb', 150);
  cloud(g, 60, 70, 0.9, 'rgba(255,255,255,0.75)');
  peaks(g, 150, [[0, 118], [44, 86], [86, 120], [130, 78], [176, 116], [214, 90], [256, 120]], '#b7c7dc', '#f7fbff');
  hills(g, 162, 8, '#e9f0f8', rand, 0.7);
  // Colina del castillo.
  g.fillStyle = '#f6f9fd';
  g.beginPath();
  g.moveTo(40, 200);
  g.quadraticCurveTo(128, 120, 216, 200);
  g.closePath();
  g.fill();
  const stone = '#8d93a5';
  const dark = '#6d7284';
  const roof = '#38497c';
  const win = '#ffd27a';
  const base = 168;
  const tower = (x: number, w: number, h: number) => {
    g.fillStyle = stone;
    g.fillRect(x - w / 2, base - h, w, h);
    g.fillStyle = dark;
    g.fillRect(x + w / 4, base - h, w / 4, h);
    g.fillStyle = roof;
    g.beginPath();
    g.moveTo(x - w / 2 - 3, base - h);
    g.lineTo(x, base - h - w * 1.3);
    g.lineTo(x + w / 2 + 3, base - h);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(x, base - h - w * 1.3);
    g.lineTo(x - w * 0.2, base - h - w * 0.8);
    g.lineTo(x + w * 0.2, base - h - w * 0.8);
    g.closePath();
    g.fill();
    g.fillStyle = win;
    g.fillRect(x - 2, base - h + 8, 4, 6);
  };
  // Muralla almenada.
  g.fillStyle = stone;
  g.fillRect(84, base - 26, 88, 26);
  for (let x = 84; x < 172; x += 8) g.fillRect(x, base - 31, 5, 5);
  g.fillStyle = '#ffffff';
  g.fillRect(84, base - 27, 88, 2);
  g.fillStyle = '#1e1a22';
  g.beginPath();
  g.moveTo(120, base);
  g.lineTo(120, base - 12);
  g.quadraticCurveTo(128, base - 22, 136, base - 12);
  g.lineTo(136, base);
  g.closePath();
  g.fill();
  tower(128, 26, 58);
  tower(86, 16, 46);
  tower(170, 16, 46);
  g.fillStyle = win;
  for (const x of [100, 112, 144, 156]) g.fillRect(x, base - 18, 3, 5);
  // Primer plano nevado con abetos.
  const snowGrd = g.createLinearGradient(0, 190, 0, SIZE);
  snowGrd.addColorStop(0, '#ffffff');
  snowGrd.addColorStop(1, '#d6e2f0');
  hills(g, 206, 7, snowGrd, rand, 0.9);
  for (const [x, y, h] of [[24, 214, 44], [50, 224, 36], [214, 216, 46], [238, 228, 34]] as const) pine(g, x, y, h, '#23473b', '#ffffff');
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 70; i++) {
    g.globalAlpha = 0.5 + rand() * 0.5;
    g.beginPath();
    g.arc(rand() * SIZE, rand() * SIZE, 0.7 + rand() * 1.3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** Volcán en erupción: cielo rojizo, ríos de lava y rocas negras. */
function volcano(g: Ctx): void {
  const rand = rng(41);
  sky(g, '#3a0e08', '#f06a2a', 170);
  // Humo.
  for (let i = 0; i < 9; i++) cloud(g, 104 + i * 9 - rand() * 20, 70 - i * 6 + rand() * 10, 0.7 + i * 0.08, 'rgba(60,45,45,0.55)');
  hills(g, 170, 8, '#5a2a1c', rand, 0.7);
  // Cono.
  const cone = g.createLinearGradient(60, 0, 200, 0);
  cone.addColorStop(0, '#6a3a2a');
  cone.addColorStop(1, '#2e1a14');
  g.fillStyle = cone;
  g.beginPath();
  g.moveTo(20, 214);
  g.lineTo(108, 102);
  g.quadraticCurveTo(128, 96, 148, 102);
  g.lineTo(236, 214);
  g.closePath();
  g.fill();
  // Resplandor del cráter y erupción.
  const crater = g.createRadialGradient(128, 102, 2, 128, 102, 46);
  crater.addColorStop(0, 'rgba(255,230,120,1)');
  crater.addColorStop(0.35, 'rgba(255,120,30,0.7)');
  crater.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = crater;
  g.fillRect(70, 50, 116, 100);
  g.fillStyle = '#ffb347';
  for (let i = 0; i < 18; i++) {
    g.beginPath();
    g.arc(128 + (rand() - 0.5) * 50, 100 - rand() * 46, 1 + rand() * 2.5, 0, Math.PI * 2);
    g.fill();
  }
  // Ríos de lava ladera abajo.
  g.lineCap = 'round';
  g.shadowColor = '#ff7a20';
  g.shadowBlur = 8;
  for (const [x0, bend, x1] of [[118, -30, 70], [130, 10, 150], [138, 40, 196]] as const) {
    g.strokeStyle = '#ff6a1a';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(x0, 106);
    g.quadraticCurveTo(x0 + bend, 160, x1, 214);
    g.stroke();
    g.strokeStyle = '#ffd36a';
    g.lineWidth = 3;
    g.stroke();
  }
  g.shadowBlur = 0;
  // Rocas negras con grietas encendidas.
  hills(g, 222, 9, '#140c0a', rand, 1.2);
  g.strokeStyle = '#ff5a14';
  g.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    let x = rand() * SIZE;
    let y = 228 + rand() * 24;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (rand() - 0.3) * 14;
      y += (rand() - 0.5) * 6;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  g.fillStyle = '#ffcf6a';
  for (let i = 0; i < 26; i++) {
    g.globalAlpha = 0.4 + rand() * 0.6;
    g.beginPath();
    g.arc(rand() * SIZE, 60 + rand() * 170, 0.6 + rand(), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** Playa: mar turquesa, olas con espuma, arena y una palmera. */
function beach(g: Ctx): void {
  const rand = rng(53);
  sky(g, '#3fa9e6', '#dff5ff', 132);
  sun(g, 74, 66, 14, '#fffbe0', 'rgba(255,250,210,0.7)');
  cloud(g, 170, 54, 1);
  cloud(g, 214, 92, 0.6);
  // Isla lejana.
  g.fillStyle = '#5f8f86';
  g.beginPath();
  g.ellipse(196, 134, 30, 7, 0, Math.PI, 0);
  g.fill();
  const sea = g.createLinearGradient(0, 132, 0, 190);
  sea.addColorStop(0, '#1a6fa8');
  sea.addColorStop(1, '#45cfd6');
  g.fillStyle = sea;
  g.fillRect(0, 132, SIZE, 70);
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 22; i++) {
    const x = rand() * SIZE;
    const y = 138 + rand() * 40;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 4 + rand() * 8, y);
    g.stroke();
  }
  // Arena y la orilla con espuma.
  const sand = g.createLinearGradient(0, 184, 0, SIZE);
  sand.addColorStop(0, '#f4dfa8');
  sand.addColorStop(1, '#dcb874');
  hills(g, 192, 5, sand, rand, 0.8);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  g.beginPath();
  for (let x = 0; x <= SIZE; x += 4) {
    const y = 186 + Math.sin(x / 14) * 2.5 + Math.sin(x / 5) * 0.8;
    if (x === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  g.fillStyle = '#c9a062';
  for (let i = 0; i < 14; i++) {
    g.beginPath();
    g.ellipse(rand() * SIZE, 205 + rand() * 50, 1.5 + rand() * 2, 1 + rand(), 0, 0, Math.PI * 2);
    g.fill();
  }
  // Palmera.
  g.strokeStyle = '#8a5a30';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(212, 250);
  g.quadraticCurveTo(222, 190, 196, 128);
  g.stroke();
  g.strokeStyle = '#6d4424';
  g.lineWidth = 1.5;
  for (let i = 0; i < 10; i++) {
    const t = i / 10;
    const x = 212 + (t < 0.5 ? t * 12 : 6 - (t - 0.5) * 30);
    const y = 250 - t * 120;
    g.beginPath();
    g.moveTo(x - 3, y);
    g.lineTo(x + 3, y - 2);
    g.stroke();
  }
  g.strokeStyle = '#2f8f3a';
  g.lineWidth = 5;
  for (const [dx, dy] of [[-44, 10], [-34, 28], [30, 14], [40, 32], [-6, -22], [16, -14]] as const) {
    g.beginPath();
    g.moveTo(196, 128);
    g.quadraticCurveTo(196 + dx * 0.5, 128 + dy * 0.3 - 14, 196 + dx, 128 + dy);
    g.stroke();
  }
}

const SCENES: Record<Biome, (g: Ctx) => void> = {
  FOREST: meadow,
  MOUNTAIN: mine,
  SNOW: castle,
  VOLCANIC: volcano,
  COAST: beach,
};

/** Lado de la textura de la vista: las ilustraciones se ven hasta unos 250 px en pantalla. */
const VIEW_SIZE = 512;

/** Ilustraciones de cada destino (tools/portals/build_portals.py), ya decodificadas. */
const viewImages = new Map<Biome, Promise<HTMLImageElement>>();

function loadViewImage(biome: Biome): Promise<HTMLImageElement> {
  let p = viewImages.get(biome);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`portal ${biome}`));
      img.src = `${import.meta.env.BASE_URL}portals/${biome.toLowerCase()}.webp`;
    });
    viewImages.set(biome, p);
  }
  return p;
}

/** Recorta lo pintado en un círculo de borde difuminado. */
function circleMask(g: Ctx): void {
  const h = VIEW_SIZE / 2;
  const mask = g.createRadialGradient(h, h, 0, h, h, h);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.82, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = mask;
  g.fillRect(0, 0, VIEW_SIZE, VIEW_SIZE);
  g.globalCompositeOperation = 'source-over';
}

/**
 * Vista del destino, recortada en un círculo. Es la ilustración del bioma
 * (generada con Gemini); mientras carga, o si no carga, se ve la versión
 * pintada en canvas.
 */
export function portalViewTexture(biome: Biome): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = VIEW_SIZE;
  c.height = VIEW_SIZE;
  const g = c.getContext('2d') as Ctx;
  g.save();
  g.scale(VIEW_SIZE / SIZE, VIEW_SIZE / SIZE);
  SCENES[biome](g);
  g.restore();
  circleMask(g);
  const t = tex(c);
  loadViewImage(biome)
    .then((img) => {
      g.clearRect(0, 0, VIEW_SIZE, VIEW_SIZE);
      g.drawImage(img, 0, 0, VIEW_SIZE, VIEW_SIZE);
      circleMask(g);
      t.needsUpdate = true;
    })
    .catch(() => {
      /* sin ilustración: queda la vista pintada */
    });
  return t;
}
