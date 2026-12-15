// Mapa del mundo (fase 4): biomas y parcelas, generados de forma determinista a
// partir de una semilla. El servidor lo siembra una vez en `world_tiles`; desde
// entonces la base de datos manda y el cliente lo recibe por la API.

import type { Biome, WorldTileType } from './types.js';

export const BIOMES: readonly Biome[] = ['MOUNTAIN', 'FOREST', 'SNOW', 'VOLCANIC', 'COAST'];

export const BIOME_LABELS: Record<Biome, string> = {
  MOUNTAIN: 'Montañas y minas enanas',
  FOREST: 'Bosque',
  SNOW: 'Tierras nevadas',
  VOLCANIC: 'Volcán',
  COAST: 'Costa',
};

export const WORLD_SIZE = 128;
export const WORLD_SEED = 20261215;
/** Lado de la celda de la rejilla de parcelas: una parcela por celda. */
export const PLOT_CELL = 8;
/** Casilla de la mazmorra oficial (la Cripta de Pruebas), en el centro del mundo. */
export const OFFICIAL_CRYPT_TILE = { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 } as const;

export interface World {
  width: number;
  height: number;
  /** Por filas: índice `y * width + x`. */
  biomes: Biome[];
  types: WorldTileType[];
}

// ------------------------------------------------------------------ ruido
/** Hash entero de una casilla de la red de ruido (0..1). */
function hash01(seed: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Ruido de valor suavizado; `scale` es el tamaño de la red en casillas. */
function valueNoise(seed: number, x: number, y: number, scale: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const a = hash01(seed, x0, y0);
  const b = hash01(seed, x0 + 1, y0);
  const c = hash01(seed, x0, y0 + 1);
  const d = hash01(seed, x0 + 1, y0 + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Tres octavas de ruido (0..1). */
function fbm(seed: number, x: number, y: number, scale: number): number {
  return (
    valueNoise(seed, x, y, scale) * 0.57 +
    valueNoise(seed + 1, x, y, scale / 2) * 0.29 +
    valueNoise(seed + 2, x, y, scale / 4) * 0.14
  );
}

// ------------------------------------------------------------ generación
/**
 * El frío crece hacia el norte y el calor hacia el sur; la costa bordea el
 * mundo; las montañas salen donde la elevación es alta y el volcán donde,
 * además, hace calor. Todo con ruido para que las fronteras no sean rectas.
 */
export function biomeAt(seed: number, x: number, y: number, width = WORLD_SIZE, height = WORLD_SIZE): Biome {
  const edge = Math.min(x, y, width - 1 - x, height - 1 - y) / (Math.min(width, height) / 2);
  if (edge + (fbm(seed + 10, x, y, 12) - 0.5) * 0.16 < 0.075) return 'COAST';
  const heat = y / (height - 1) + (fbm(seed + 20, x, y, 26) - 0.5) * 0.6;
  const elevation = fbm(seed + 30, x, y, 22);
  if (heat < 0.18) return 'SNOW';
  if (heat > 0.78 && elevation > 0.5) return 'VOLCANIC';
  if (elevation > 0.6) return 'MOUNTAIN';
  return 'FOREST';
}

/**
 * Genera el mundo: biomas por ruido y una parcela por celda de `PLOT_CELL`,
 * en una posición pseudoaleatoria dentro de la celda (nunca en su borde, así
 * que dos parcelas quedan al menos a 3 casillas). La celda central aloja la
 * mazmorra oficial en lugar de una parcela.
 */
export function generateWorld(seed = WORLD_SEED, size = WORLD_SIZE): World {
  const biomes: Biome[] = [];
  const types: WorldTileType[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      biomes.push(biomeAt(seed, x, y, size, size));
      types.push('EMPTY');
    }
  }
  const cells = Math.floor(size / PLOT_CELL);
  const official = { x: Math.floor(size / 2), y: Math.floor(size / 2) };
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const x0 = cx * PLOT_CELL;
      const y0 = cy * PLOT_CELL;
      if (official.x >= x0 && official.x < x0 + PLOT_CELL && official.y >= y0 && official.y < y0 + PLOT_CELL) continue;
      const span = PLOT_CELL - 3;
      const x = x0 + 1 + Math.floor(hash01(seed + 40, cx, cy) * span);
      const y = y0 + 1 + Math.floor(hash01(seed + 41, cx, cy) * span);
      types[y * size + x] = 'PLAYER_PLOT';
    }
  }
  types[official.y * size + official.x] = 'OFFICIAL_DUNGEON';
  return { width: size, height: size, biomes, types };
}

// ------------------------------------------------------------ transporte
const BIOME_CODE: Record<Biome, string> = { MOUNTAIN: 'M', FOREST: 'F', SNOW: 'S', VOLCANIC: 'V', COAST: 'C' };
const TYPE_CODE: Record<WorldTileType, string> = { EMPTY: '.', OFFICIAL_DUNGEON: 'O', PLAYER_PLOT: 'P' };
const BIOME_BY_CODE = new Map(Object.entries(BIOME_CODE).map(([k, v]) => [v, k as Biome]));
const TYPE_BY_CODE = new Map(Object.entries(TYPE_CODE).map(([k, v]) => [v, k as WorldTileType]));

/** Forma compacta para la API: un carácter por casilla, por filas. */
export interface WorldData {
  width: number;
  height: number;
  biomes: string;
  types: string;
}

export function encodeWorld(w: World): WorldData {
  return {
    width: w.width,
    height: w.height,
    biomes: w.biomes.map((b) => BIOME_CODE[b]).join(''),
    types: w.types.map((t) => TYPE_CODE[t]).join(''),
  };
}

export function decodeWorld(d: WorldData): World {
  const n = d.width * d.height;
  if (!Number.isInteger(n) || n <= 0 || d.biomes.length !== n || d.types.length !== n) throw new Error('Mundo con tamaño inválido');
  const biomes: Biome[] = [];
  const types: WorldTileType[] = [];
  for (let i = 0; i < n; i++) {
    const b = BIOME_BY_CODE.get(d.biomes[i] as string);
    const t = TYPE_BY_CODE.get(d.types[i] as string);
    if (!b || !t) throw new Error('Mundo con casillas inválidas');
    biomes.push(b);
    types.push(t);
  }
  return { width: d.width, height: d.height, biomes, types };
}

export function worldTile(w: World, x: number, y: number): { biome: Biome; type: WorldTileType } | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= w.width || y >= w.height) return null;
  const i = y * w.width + x;
  return { biome: w.biomes[i] as Biome, type: w.types[i] as WorldTileType };
}
