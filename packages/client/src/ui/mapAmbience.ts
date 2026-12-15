// Vida del mapamundi: nubes con su sombra, oleaje en la orilla, brasas en el
// volcán, destellos en la nieve y bandadas de pájaros. Todo es función del tiempo
// (sin estado), así que un instante fijo da una imagen quieta para quien prefiere
// menos movimiento.
import type { World } from '@dungeon/shared';

/** Vista del mapa: píxeles CSS por casilla y dónde cae el origen del mundo. */
export interface View {
  scale: number;
  ox: number;
  oy: number;
  width: number;
  height: number;
}

/** Lado de la textura de nubes (celdas) y tamaño de cada celda en casillas. */
const CLOUD_CELLS = 192;
const CLOUD_CELL = 0.75;
const CLOUD_SPAN = CLOUD_CELLS * CLOUD_CELL;
/** Casillas por segundo. */
const WIND = { x: 0.9, y: 0.22 };
/** Las nubes están más cerca que el suelo: al arrastrar se mueven algo más. */
const PARALLAX = 1.12;
const SHADOW_OFFSET = { x: 2.5, y: 4 };
const SHORE = 5;
const FLOCK_PERIOD = 18;

interface Spark {
  x: number;
  y: number;
  phase: number;
  lava: boolean;
}

/** Pseudoaleatorio estable en [0, 1) para una celda. */
function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class MapAmbience {
  private readonly clouds: HTMLCanvasElement;
  private readonly shadows: HTMLCanvasElement;
  private sparks: Spark[] = [];
  private world: World | null = null;

  constructor() {
    [this.clouds, this.shadows] = paintClouds();
  }

  setWorld(world: World): void {
    this.world = world;
    this.sparks = [];
    for (let i = 0; i < world.biomes.length; i++) {
      const biome = world.biomes[i];
      if (biome !== 'VOLCANIC' && biome !== 'SNOW') continue;
      const x = i % world.width;
      const y = Math.floor(i / world.width);
      if (hash(x, y, 7) < (biome === 'VOLCANIC' ? 0.09 : 0.06)) this.sparks.push({ x, y, phase: hash(x, y, 8), lava: biome === 'VOLCANIC' });
    }
  }

  /** Bajo los marcadores: lo que pasa en el suelo y en el mar. */
  drawGround(g: CanvasRenderingContext2D, v: View, t: number): void {
    this.drawShore(g, v, t);
    this.drawSparks(g, v, t);
    this.drawClouds(g, v, t, this.shadows, SHADOW_OFFSET, 0.24);
  }

  /** También bajo los marcadores, que siempre se tienen que leer. `strength` atenúa las nubes. */
  drawSky(g: CanvasRenderingContext2D, v: View, t: number, strength: number): void {
    this.drawBirds(g, v, t);
    // De cerca la vista «baja» de las nubes: dejan ver el terreno.
    const near = Math.min(1, Math.max(0, (v.scale - 10) / 18));
    this.drawClouds(g, v, t, this.clouds, { x: 0, y: 0 }, (0.8 - near * 0.5) * strength);
  }

  private drawClouds(g: CanvasRenderingContext2D, v: View, t: number, image: HTMLCanvasElement, off: { x: number; y: number }, alpha: number): void {
    const size = CLOUD_SPAN * v.scale;
    const start = (origin: number, half: number, wind: number, shift: number) => {
      const at = half + (origin - half) * PARALLAX + (wind * t + shift) * v.scale;
      return (((at % size) + size) % size) - size;
    };
    const x0 = start(v.ox, v.width / 2, WIND.x, off.x);
    const y0 = start(v.oy, v.height / 2, WIND.y, off.y);
    g.globalAlpha = alpha;
    for (let y = y0; y < v.height; y += size) for (let x = x0; x < v.width; x += size) g.drawImage(image, x, y, size, size);
    g.globalAlpha = 1;
  }

  /** Olas que rompen alrededor del mundo y reflejos mar adentro. */
  private drawShore(g: CanvasRenderingContext2D, v: View, t: number): void {
    const w = this.world;
    if (!w) return;
    const s = v.scale;
    const x0 = Math.floor(-v.ox / s);
    const y0 = Math.floor(-v.oy / s);
    const x1 = Math.ceil((v.width - v.ox) / s);
    const y1 = Math.ceil((v.height - v.oy) / s);
    if (x0 >= 0 && y0 >= 0 && x1 <= w.width && y1 <= w.height) return;
    g.fillStyle = '#7fb0b8';
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (y >= 0 && y < w.height && x >= 0 && x < w.width) {
          x = w.width - 1; // dentro del mundo no hay mar: salta al otro lado
          continue;
        }
        const d = Math.hypot(Math.max(-x, x - w.width + 1, 0), Math.max(-y, y - w.height + 1, 0));
        const r = hash(x, y, 3);
        let a = 0;
        if (d <= SHORE) a = (1 - (d - 1) / SHORE) * (0.2 + 0.16 * Math.sin(t * 1.3 + d * 1.5 + r * 1.6));
        else if (r < 0.05) a = 0.22 * Math.max(0, Math.sin(t * 0.9 + r * 900));
        if (a <= 0.01) continue;
        g.globalAlpha = a;
        g.fillRect(v.ox + x * s, v.oy + y * s, s + 0.5, d <= SHORE ? s + 0.5 : s * 0.4);
      }
    }
    g.globalAlpha = 1;
  }

  private drawSparks(g: CanvasRenderingContext2D, v: View, t: number): void {
    const s = v.scale;
    for (const p of this.sparks) {
      const x = v.ox + p.x * s;
      const y = v.oy + p.y * s;
      if (x < -s || y < -s || x > v.width || y > v.height + s * 4) continue;
      if (!p.lava) {
        const a = Math.max(0, Math.sin(t * 1.4 + p.phase * 40)) ** 6;
        if (a < 0.02) continue;
        g.globalAlpha = a;
        g.fillStyle = '#ffffff';
        g.fillRect(x + s * 0.35, y + s * 0.35, s * 0.3, s * 0.3);
        continue;
      }
      g.globalAlpha = 0.3 + 0.3 * Math.sin(t * 1.1 + p.phase * 30);
      g.fillStyle = '#ff7a1e';
      g.fillRect(x, y, s, s);
      // Una de cada pocas brasas suelta chispas que suben y se apagan.
      if (p.phase > 0.45) continue;
      const up = (t * 0.35 + p.phase * 10) % 1;
      g.globalAlpha = (1 - up) * 0.9;
      g.fillStyle = '#ffc46a';
      const dot = Math.max(1.5, s * 0.18);
      g.fillRect(x + s * (0.5 + 0.4 * Math.sin(up * 6 + p.phase * 20)), y - up * s * 3.5, dot, dot);
    }
    g.globalAlpha = 1;
  }

  /** Una bandada en uve cruza la vista cada cierto tiempo. */
  private drawBirds(g: CanvasRenderingContext2D, v: View, t: number): void {
    const n = Math.floor(t / FLOCK_PERIOD);
    const k = (t % FLOCK_PERIOD) / (FLOCK_PERIOD * 0.8);
    if (k > 1) return;
    const left = hash(n, 1) < 0.5;
    const span = v.width + 160;
    const x = left ? -80 + k * span : v.width + 80 - k * span;
    const y = v.height * (0.15 + 0.6 * hash(n, 2)) + (hash(n, 3) - 0.5) * k * v.height * 0.4;
    const px = Math.max(2, Math.round(v.scale / 6));
    const back = left ? -1 : 1;
    g.fillStyle = '#14100c';
    g.globalAlpha = 0.75;
    for (let i = 0; i < 7; i++) {
      const row = Math.ceil(i / 2);
      const bx = Math.round(x + back * row * px * 5);
      const by = Math.round(y + (i % 2 === 0 ? 1 : -1) * row * px * 3.5);
      // Dos posturas de ala: arriba y abajo.
      const wing = Math.sin(t * 9 + i * 1.7) > 0 ? -px : px * 0.5;
      g.fillRect(bx, by, px, px);
      g.fillRect(bx - px, by + wing, px, px);
      g.fillRect(bx + px, by + wing, px, px);
    }
    g.globalAlpha = 1;
  }
}

/** Nubes y sombras en dos texturas que se repiten sin costura, con los mismos píxeles gordos que el terreno. */
function paintClouds(): [HTMLCanvasElement, HTMLCanvasElement] {
  const n = CLOUD_CELLS;
  const density = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let sum = 0;
      let amp = 0.5;
      for (let cell = 24, o = 0; cell >= 3; cell /= 2, o++, amp /= 2) sum += amp * tiledNoise(x, y, cell, n / cell, o);
      density[y * n + x] = sum / 0.9375;
    }
  }
  const at = (x: number, y: number) => density[((y + n) % n) * n + ((x + n) % n)] ?? 0;
  const paint = (color: (d: number, x: number, y: number) => [number, number, number, number]) => {
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) img.data.set(color(at(x, y), x, y), (y * n + x) * 4);
    g.putImageData(img, 0, 0);
    return c;
  };
  const EDGE = 0.62;
  const clouds = paint((d, x, y) => {
    if (d < EDGE) return [0, 0, 0, 0];
    const alpha = d < EDGE + 0.03 ? 110 : d < EDGE + 0.07 ? 185 : 240;
    // Luz desde arriba: el borde inferior queda en sombra.
    if (at(x, y + 2) < EDGE) return [186, 194, 212, alpha];
    if (at(x, y - 2) < EDGE) return [255, 255, 255, alpha];
    return [246, 246, 248, alpha];
  });
  const shadows = paint((d) => [4, 8, 14, d < EDGE ? 0 : d < EDGE + 0.03 ? 130 : 255]);
  return [clouds, shadows];
}

/** Ruido de valor suavizado que se repite cada `period` celdas. */
function tiledNoise(x: number, y: number, cell: number, period: number, seed: number): number {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  const ease = (k: number) => k * k * (3 - 2 * k);
  const fx = ease(x / cell - gx);
  const fy = ease(y / cell - gy);
  const v = (i: number, j: number) => hash((gx + i) % period, (gy + j) % period, seed + 20);
  const top = v(0, 0) + (v(1, 0) - v(0, 0)) * fx;
  const bottom = v(0, 1) + (v(1, 1) - v(0, 1)) * fx;
  return top + (bottom - top) * fy;
}
