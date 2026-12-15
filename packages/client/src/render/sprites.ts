// Sprites 2D dibujados proceduralmente en canvas (billboards).
import * as THREE from 'three';
import type { Biome, CharacterClass } from '@dungeon/shared';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Esqueleto con espada oxidada (256x512). */
export function skeletonTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 512);
  const bone = '#ddd3b8';
  const boneDark = '#8f846b';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const stroke = (w: number, color: string, pts: [number, number][]) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.stroke();
  };
  const boneLine = (w: number, pts: [number, number][]) => {
    stroke(w + 4, '#2a241a', pts);
    stroke(w, bone, pts);
    stroke(Math.max(1, w * 0.3), '#fffbe9', pts.map(([x, y]) => [x - w * 0.18, y - 1]));
  };
  // Piernas
  boneLine(11, [[108, 300], [100, 395], [104, 490]]);
  boneLine(11, [[148, 300], [158, 395], [154, 490]]);
  boneLine(9, [[104, 490], [84, 500]]);
  boneLine(9, [[154, 490], [176, 500]]);
  // Pelvis
  g.fillStyle = bone;
  g.strokeStyle = '#2a241a';
  g.lineWidth = 4;
  g.beginPath();
  g.ellipse(128, 292, 34, 18, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  // Columna
  boneLine(9, [[128, 282], [126, 150]]);
  // Costillas
  for (let i = 0; i < 5; i++) {
    const y = 160 + i * 20;
    const w = 46 - i * 4;
    g.strokeStyle = '#2a241a';
    g.lineWidth = 9;
    g.beginPath();
    g.ellipse(127, y + 4, w, 12, 0, Math.PI * 0.05, Math.PI * 0.95);
    g.stroke();
    g.strokeStyle = bone;
    g.lineWidth = 5;
    g.stroke();
  }
  // Clavículas y brazos (el derecho sostiene la espada)
  boneLine(9, [[82, 150], [174, 150]]);
  boneLine(9, [[82, 152], [66, 225], [72, 290]]);
  boneLine(9, [[174, 152], [196, 215], [214, 250]]);
  // Espada oxidada
  stroke(14, '#2a241a', [[214, 250], [236, 70]]);
  stroke(9, '#7d6a55', [[214, 250], [236, 70]]);
  stroke(3, '#b59c7a', [[212, 248], [233, 72]]);
  stroke(10, '#3a2a1a', [[196, 262], [234, 240]]);
  // Cráneo
  const grd = g.createRadialGradient(118, 80, 8, 128, 96, 60);
  grd.addColorStop(0, '#fffbe9');
  grd.addColorStop(1, boneDark);
  g.fillStyle = grd;
  g.strokeStyle = '#2a241a';
  g.lineWidth = 5;
  g.beginPath();
  g.ellipse(128, 92, 42, 48, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  // Mandíbula
  g.beginPath();
  g.roundRect(104, 120, 48, 28, 8);
  g.fill();
  g.stroke();
  g.strokeStyle = '#2a241a';
  g.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(108 + i * 8, 124);
    g.lineTo(108 + i * 8, 142);
    g.stroke();
  }
  // Cuencas con brillo
  for (const ex of [110, 146]) {
    g.fillStyle = '#0b0705';
    g.beginPath();
    g.ellipse(ex, 92, 12, 14, 0, 0, Math.PI * 2);
    g.fill();
    const eye = g.createRadialGradient(ex, 94, 0, ex, 94, 9);
    eye.addColorStop(0, '#ffe2a0');
    eye.addColorStop(0.4, '#ff5a1a');
    eye.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = eye;
    g.beginPath();
    g.arc(ex, 94, 9, 0, Math.PI * 2);
    g.fill();
  }
  // Nariz
  g.fillStyle = '#0b0705';
  g.beginPath();
  g.moveTo(128, 104);
  g.lineTo(121, 116);
  g.lineTo(135, 116);
  g.fill();
  return tex(c);
}

const CLASS_COLORS: Record<CharacterClass, string> = {
  WARRIOR: '#9c2f2f',
  MAGE: '#3a4fb0',
  RANGER: '#2f7a3a',
  CLERIC: '#c9b26a',
};

/** Aventurero encapuchado (otros jugadores en modo online). */
export function adventurerTexture(cls: CharacterClass): THREE.CanvasTexture {
  const [c, g] = canvas(256, 512);
  const color = CLASS_COLORS[cls];
  // Capa
  const cloak = g.createLinearGradient(0, 100, 0, 500);
  cloak.addColorStop(0, color);
  cloak.addColorStop(1, '#120c08');
  g.fillStyle = cloak;
  g.strokeStyle = '#100a06';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(128, 40);
  g.bezierCurveTo(70, 50, 64, 130, 74, 170);
  g.lineTo(44, 495);
  g.lineTo(212, 495);
  g.lineTo(182, 170);
  g.bezierCurveTo(192, 130, 186, 50, 128, 40);
  g.fill();
  g.stroke();
  // Rostro en sombra
  g.fillStyle = '#0d0907';
  g.beginPath();
  g.ellipse(128, 120, 30, 38, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e8c07a';
  g.beginPath();
  g.arc(117, 120, 3.5, 0, Math.PI * 2);
  g.arc(139, 120, 3.5, 0, Math.PI * 2);
  g.fill();
  // Cinturón
  g.fillStyle = '#3b2412';
  g.fillRect(70, 290, 116, 14);
  g.fillStyle = '#c9a24a';
  g.fillRect(120, 288, 16, 18);
  return tex(c);
}

/** Destello radial aditivo (llamas, proyectiles, runas). */
export function glowTexture(inner = '#fff6d0', outer = 'rgba(255,120,20,0)'): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.25, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return tex(c);
}

/** Colores del portal de salida según el bioma al que lleva. */
export interface PortalPalette {
  /** Centro del remolino (casi blanco). */
  core: string;
  /** Borde del remolino, el anillo del suelo y la luz. */
  edge: string;
  /** Partículas que suben del portal (hojas, nieve, ascuas, espuma, polvo). */
  mote: string;
}

export const PORTAL_PALETTES: Record<Biome, PortalPalette> = {
  MOUNTAIN: { core: '#f3eee4', edge: '#9aa3b4', mote: '#d8cdb8' },
  FOREST: { core: '#e9ffd6', edge: '#4fae45', mote: '#9be070' },
  SNOW: { core: '#ffffff', edge: '#8fd0ff', mote: '#ffffff' },
  VOLCANIC: { core: '#fff1b8', edge: '#ff5a1f', mote: '#ffb347' },
  COAST: { core: '#effcff', edge: '#2fa6cf', mote: '#bff3ff' },
};

/**
 * Remolino del portal (256x256): un óvalo con borde brillante, el interior del
 * color del bioma y cuatro brazos en espiral que se aclaran hacia el centro.
 * Se dibuja con mezcla aditiva y se gira en escena.
 */
export function portalTexture(p: PortalPalette): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const C = 128;
  // Interior: del centro claro al color del bioma, y un halo que se apaga fuera del borde.
  const fill = g.createRadialGradient(C, C, 0, C, C, 128);
  fill.addColorStop(0, p.core);
  fill.addColorStop(0.3, `${p.edge}cc`);
  fill.addColorStop(0.72, `${p.edge}66`);
  fill.addColorStop(0.86, `${p.edge}33`);
  fill.addColorStop(1, `${p.edge}00`);
  g.fillStyle = fill;
  g.fillRect(0, 0, 256, 256);
  // Brazos en espiral, trazos continuos que se afinan hacia fuera.
  g.lineCap = 'round';
  for (let arm = 0; arm < 4; arm++) {
    let prev: [number, number] | null = null;
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const a = arm * (Math.PI / 2) + t * Math.PI * 1.9;
      const r = 6 + t * 98;
      const pt: [number, number] = [C + Math.cos(a) * r, C + Math.sin(a) * r];
      if (prev) {
        g.strokeStyle = t < 0.45 ? p.core : p.edge;
        g.globalAlpha = 0.9 * (1 - t * 0.7);
        g.lineWidth = 9 - t * 6;
        g.beginPath();
        g.moveTo(prev[0], prev[1]);
        g.lineTo(pt[0], pt[1]);
        g.stroke();
      }
      prev = pt;
    }
  }
  // Borde del portal.
  g.globalAlpha = 1;
  for (const [w, color, alpha] of [[14, p.edge, 0.55], [6, p.core, 0.9]] as const) {
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.arc(C, C, 108, 0, Math.PI * 2);
    g.stroke();
  }
  g.globalAlpha = 1;
  return tex(c);
}

/** Llama con forma de gota. */
export function flameTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 128);
  const grd = g.createRadialGradient(32, 92, 2, 32, 80, 60);
  grd.addColorStop(0, 'rgba(255,255,220,1)');
  grd.addColorStop(0.25, 'rgba(255,200,80,0.95)');
  grd.addColorStop(0.6, 'rgba(255,90,10,0.6)');
  grd.addColorStop(1, 'rgba(120,20,0,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(32, 4);
  g.bezierCurveTo(48, 40, 62, 70, 56, 96);
  g.bezierCurveTo(50, 122, 14, 122, 8, 96);
  g.bezierCurveTo(2, 70, 16, 40, 32, 4);
  g.fill();
  return tex(c);
}

/** Barra de vida flotante; devuelve una función para redibujarla. */
export function createHealthBar(): { sprite: THREE.Sprite; set(fraction: number, windup: boolean): void } {
  const [c, g] = canvas(128, 20);
  const texture = tex(c);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: true, transparent: true, fog: false }));
  sprite.scale.set(0.7, 0.1, 1);
  let last = -1;
  let lastWindup = false;
  const set = (fraction: number, windup: boolean) => {
    const f = Math.max(0, Math.min(1, fraction));
    if (Math.abs(f - last) < 0.002 && windup === lastWindup) return;
    last = f;
    lastWindup = windup;
    g.clearRect(0, 0, 128, 20);
    g.fillStyle = 'rgba(0,0,0,0.75)';
    g.fillRect(0, 0, 128, 20);
    g.fillStyle = windup ? '#ff8a1a' : f > 0.5 ? '#c0392b' : '#e74c3c';
    g.fillRect(3, 3, 122 * f, 14);
    g.strokeStyle = windup ? '#ffd27a' : '#5a1a10';
    g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 18);
    texture.needsUpdate = true;
  };
  set(1, false);
  return { sprite, set };
}

/** Texto flotante (números de daño, avisos). */
export function textSprite(text: string, color: string, size = 64): THREE.Sprite {
  const [c, g] = canvas(256, 96);
  g.font = `bold ${size}px Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.strokeText(text, 128, 48);
  g.fillStyle = color;
  g.fillText(text, 128, 48);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), transparent: true, depthTest: false, fog: false }));
  sprite.scale.set(0.9, 0.34, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export type LootIcon = 'GOLD' | 'KEY' | 'POTION' | 'EMPTY';

/**
 * Etiqueta de botín que sale de un cofre: icono dibujado y texto con contorno.
 * Devuelve el tamaño del lienzo para escalar el sprite sin deformarlo.
 */
export function lootTagTexture(icon: LootIcon, text: string, color: string): { texture: THREE.CanvasTexture; width: number; height: number } {
  const font = 'bold 44px Georgia, serif';
  const [, probe] = canvas(1, 1);
  probe.font = font;
  const iconW = icon === 'EMPTY' ? 0 : 52;
  const height = 72;
  const width = Math.ceil(iconW + probe.measureText(text).width + 24);
  const [c, g] = canvas(width, height);
  const cy = height / 2;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (icon === 'GOLD') {
    for (const [dx, dy] of [[-4, 8], [4, 0], [-2, -8]] as const) {
      g.beginPath();
      g.ellipse(26 + dx, cy + dy, 17, 9, 0, 0, Math.PI * 2);
      g.fillStyle = '#ffcf4a';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#3a2405';
      g.stroke();
      g.beginPath();
      g.ellipse(26 + dx, cy + dy, 10, 4.5, 0, 0, Math.PI * 2);
      g.strokeStyle = '#b07a12';
      g.lineWidth = 2;
      g.stroke();
    }
  } else if (icon === 'KEY') {
    const stroke = (w: number, style: string) => {
      g.lineWidth = w;
      g.strokeStyle = style;
      g.beginPath();
      g.arc(16, cy, 9, 0, Math.PI * 2);
      g.moveTo(25, cy);
      g.lineTo(46, cy);
      g.moveTo(40, cy);
      g.lineTo(40, cy + 9);
      g.moveTo(46, cy);
      g.lineTo(46, cy + 11);
      g.stroke();
    };
    stroke(11, '#120a04');
    stroke(5, color);
  } else if (icon === 'POTION') {
    g.beginPath();
    g.arc(26, cy + 7, 15, 0, Math.PI * 2);
    g.rect(20, cy - 20, 12, 14);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#2a0606';
    g.stroke();
    g.fillStyle = '#8a5a2a';
    g.fillRect(19, cy - 26, 14, 8);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath();
    g.arc(20, cy + 2, 4, 0, Math.PI * 2);
    g.fill();
  }
  g.font = font;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.strokeText(text, iconW + 10, cy + 2);
  g.fillStyle = color;
  g.fillText(text, iconW + 10, cy + 2);
  return { texture: tex(c), width, height };
}

/** Bocadillo de chat: medidas del lienzo (px). */
const BUBBLE_FONT = 30;
const BUBBLE_LINE = 38;
const BUBBLE_MAX_TEXT_W = 420;
const BUBBLE_PAD_X = 20;
const BUBBLE_PAD_Y = 14;
const BUBBLE_TAIL = 18;
const BUBBLE_MAX_LINES = 6;

/** Parte el texto en líneas que caben en `maxWidth`; corta también las palabras demasiado largas. */
export function wrapText(g: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const push = (l: string) => lines.push(l);
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (g.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) push(line);
    line = '';
    // Palabra más ancha que la línea: se trocea letra a letra.
    let rest = word;
    while (g.measureText(rest).width > maxWidth) {
      let n = rest.length - 1;
      while (n > 1 && g.measureText(rest.slice(0, n)).width > maxWidth) n--;
      push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = `${kept[maxLines - 1]}…`;
    while (last.length > 1 && g.measureText(last).width > maxWidth) last = `${last.slice(0, -2)}…`;
    kept[maxLines - 1] = last;
    return kept;
  }
  return lines;
}

/**
 * Bocadillo de pergamino con el texto ajustado en varias líneas y el pico
 * abajo en el centro. Devuelve la textura y su tamaño en píxeles.
 */
export function speechBubbleTexture(text: string): { texture: THREE.CanvasTexture; width: number; height: number } {
  const font = `${BUBBLE_FONT}px Georgia, serif`;
  const [, probe] = canvas(1, 1);
  probe.font = font;
  const lines = wrapText(probe, text, BUBBLE_MAX_TEXT_W, BUBBLE_MAX_LINES);
  const textW = Math.max(...lines.map((l) => probe.measureText(l).width), BUBBLE_FONT);
  const boxW = Math.ceil(textW + BUBBLE_PAD_X * 2);
  const boxH = lines.length * BUBBLE_LINE + BUBBLE_PAD_Y * 2;
  const m = 4; // margen para el trazo
  const width = boxW + m * 2;
  const height = boxH + BUBBLE_TAIL + m * 2;
  const [c, g] = canvas(width, height);
  // Globo con pico
  const x0 = m;
  const y0 = m;
  const r = 16;
  const cx = width / 2;
  const bottom = y0 + boxH;
  g.beginPath();
  g.moveTo(x0 + r, y0);
  g.arcTo(x0 + boxW, y0, x0 + boxW, bottom, r);
  g.arcTo(x0 + boxW, bottom, x0, bottom, r);
  g.lineTo(cx + 12, bottom);
  g.lineTo(cx, bottom + BUBBLE_TAIL);
  g.lineTo(cx - 12, bottom);
  g.arcTo(x0, bottom, x0, y0, r);
  g.arcTo(x0, y0, x0 + boxW, y0, r);
  g.closePath();
  const paper = g.createLinearGradient(0, y0, 0, bottom);
  paper.addColorStop(0, '#f6ead0');
  paper.addColorStop(1, '#e2cfa6');
  g.fillStyle = paper;
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#4a3218';
  g.stroke();
  // Texto
  g.font = font;
  g.fillStyle = '#2a1a0c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, cx, y0 + BUBBLE_PAD_Y + BUBBLE_LINE * (i + 0.5)));
  return { texture: tex(c), width, height };
}

/** Tiempo en pantalla de un bocadillo: más largo cuanto más texto (ms). */
export function speechDurationMs(text: string): number {
  return Math.min(10000, Math.max(3500, 2500 + text.length * 60));
}
