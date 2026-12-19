// World map (phase 4): biomes and plots, generated deterministically from a
// seed. The server seeds it once into `world_tiles`; from then on the database
// is the authority and the client receives it through the API.

import type { Biome, WorldTileType } from './types.js';

export const BIOMES: readonly Biome[] = ['MOUNTAIN', 'FOREST', 'SNOW', 'VOLCANIC', 'COAST'];

export const BIOME_LABELS: Record<Biome, string> = {
  MOUNTAIN: 'Mountains and dwarven mines',
  FOREST: 'Forest',
  SNOW: 'Snowlands',
  VOLCANIC: 'Volcano',
  COAST: 'Coast',
};

export const WORLD_SIZE = 128;
export const WORLD_SEED = 20261215;
/** Side of a cell of the plot grid: one plot per cell. */
export const PLOT_CELL = 8;
/** Tile of the official dungeon (the Test Crypt), at the center of the world. */
export const OFFICIAL_CRYPT_TILE = { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 } as const;

export interface World {
  width: number;
  height: number;
  /** Row by row: index `y * width + x`. */
  biomes: Biome[];
  types: WorldTileType[];
}

// ------------------------------------------------------------------ noise
/** Integer hash of a noise-lattice point (0..1). */
function hash01(seed: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smoothed value noise; `scale` is the lattice size in tiles. */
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

/** Three octaves of noise (0..1). */
function fbm(seed: number, x: number, y: number, scale: number): number {
  return (
    valueNoise(seed, x, y, scale) * 0.57 +
    valueNoise(seed + 1, x, y, scale / 2) * 0.29 +
    valueNoise(seed + 2, x, y, scale / 4) * 0.14
  );
}

// ------------------------------------------------------------ generation
/**
 * Cold grows toward the north and heat toward the south; the coast borders the
 * world; mountains appear where elevation is high and the volcano where, in
 * addition, it is hot. All of it uses noise so borders are not straight.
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
 * Generates the world: biomes from noise and one plot per `PLOT_CELL` cell, at
 * a pseudo-random position inside the cell (never on its edge, so two plots
 * are at least 3 tiles apart). The central cell holds the official dungeon
 * instead of a plot.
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

// ------------------------------------------------------------ transport
const BIOME_CODE: Record<Biome, string> = { MOUNTAIN: 'M', FOREST: 'F', SNOW: 'S', VOLCANIC: 'V', COAST: 'C' };
const TYPE_CODE: Record<WorldTileType, string> = { EMPTY: '.', OFFICIAL_DUNGEON: 'O', PLAYER_PLOT: 'P' };
const BIOME_BY_CODE = new Map(Object.entries(BIOME_CODE).map(([k, v]) => [v, k as Biome]));
const TYPE_BY_CODE = new Map(Object.entries(TYPE_CODE).map(([k, v]) => [v, k as WorldTileType]));

/** Compact form for the API: one character per tile, row by row. */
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
  if (!Number.isInteger(n) || n <= 0 || d.biomes.length !== n || d.types.length !== n) throw new Error('World with an invalid size');
  const biomes: Biome[] = [];
  const types: WorldTileType[] = [];
  for (let i = 0; i < n; i++) {
    const b = BIOME_BY_CODE.get(d.biomes[i] as string);
    const t = TYPE_BY_CODE.get(d.types[i] as string);
    if (!b || !t) throw new Error('World with invalid tiles');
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
