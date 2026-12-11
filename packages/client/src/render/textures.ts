// Texturas procedurales en Canvas: color + relieve (bumpMap) + rugosidad.
import * as THREE from 'three';
import { generateStone, type StoneMaps, type StoneOptions } from './stone';

type RGB = [number, number, number];


function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruido de valor 2D periódico (tileable) con interpolación suave. */
function makeNoise(seed: number, period: number) {
  const rnd = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const at = (x: number, y: number) => grid[(((y % period) + period) % period) * period + (((x % period) + period) % period)] as number;
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** fBm tileable sobre una textura de `size` px. */
function makeFbm(seed: number, size: number, baseCells: number, octaves: number) {
  const layers = Array.from({ length: octaves }, (_, i) => makeNoise(seed + i * 101, baseCells * 2 ** i));
  return (px: number, py: number) => {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const cells = baseCells * 2 ** i;
      sum += (layers[i] as (x: number, y: number) => number)((px / size) * cells, (py / size) * cells) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

interface TextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function canvasTexture(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

function newCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D, ImageData] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  return [c, ctx, ctx.createImageData(size, size)];
}

/** Tablones de madera con flejes de hierro (puertas). */
function woodDoor(size: number, seed: number): TextureSet {
  const [colorC, colorCtx, colorImg] = newCanvas(size);
  const [bumpC, bumpCtx, bumpImg] = newCanvas(size);
  const grain = makeFbm(seed, size, 4, 4);
  const planks = 5;
  const pw = size / planks;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = Math.floor(x / pw);
      const lx = x - p * pw;
      const gap = lx < 3 || lx > pw - 3;
      const g = grain(x * 0.25 + p * 37, y * 2.2);
      const stripes = 0.5 + 0.5 * Math.sin((x + g * 40) * 0.25);
      const band = (y > size * 0.16 && y < size * 0.22) || (y > size * 0.78 && y < size * 0.84);
      const rivet = band && Math.hypot(lx - pw / 2, (y % (size * 0.62)) - size * 0.19) < 5;
      let rgb: RGB;
      let h: number;
      if (band) {
        const k = 0.5 + g * 0.4 + (rivet ? 0.4 : 0);
        rgb = [58 * k, 56 * k, 54 * k];
        h = rivet ? 1 : 0.85;
      } else if (gap) {
        rgb = [18, 11, 6];
        h = 0.1;
      } else {
        const k = 0.6 + stripes * 0.25 + g * 0.35;
        rgb = [104 * k, 66 * k, 36 * k];
        h = 0.55 + stripes * 0.15 + g * 0.15;
      }
      const i = (y * size + x) * 4;
      colorImg.data[i] = rgb[0];
      colorImg.data[i + 1] = rgb[1];
      colorImg.data[i + 2] = rgb[2];
      colorImg.data[i + 3] = 255;
      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = h * 255;
      bumpImg.data[i + 3] = 255;
    }
  }
  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  const bump = canvasTexture(bumpC, false);
  return { map: canvasTexture(colorC, true), bumpMap: bump, roughnessMap: bump };
}

export type Quality = 'high' | 'low';

export interface DungeonMaterials {
  quality: Quality;
  /** Variantes de pared (se asignan por casilla para evitar repetición). */
  walls: THREE.MeshStandardMaterial[];
  floors: THREE.MeshStandardMaterial[];
  /**
   * Suelo sin desplazamiento para casillas con objetos planos encima (runa de
   * salida, placas, rejilla de pinchos): el relieve los atravesaría.
   */
  floorFlat: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  door: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
  pitBottom: THREE.MeshBasicMaterial;
}

function dataTexture(maps: StoneMaps, key: 'color' | 'normal' | 'roughness' | 'displacement'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = maps.width;
  c.height = maps.height;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.putImageData(new ImageData(maps[key] as Uint8ClampedArray<ArrayBuffer>, maps.width, maps.height), 0, 0);
  return canvasTexture(c, key === 'color');
}

function stoneMaterial(maps: StoneMaps, displacementScale: number, quality: Quality): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: dataTexture(maps, 'color'),
    normalMap: dataTexture(maps, 'normal'),
    normalScale: new THREE.Vector2(1, 1),
    roughnessMap: dataTexture(maps, 'roughness'),
    roughness: 1,
    metalness: 0,
  });
  if (quality === 'high') {
    mat.displacementMap = dataTexture(maps, 'displacement');
    mat.displacementScale = displacementScale;
  }
  mat.shadowSide = THREE.DoubleSide;
  return mat;
}

/**
 * Pool de Web Workers para generar la piedra en paralelo sin congelar la UI.
 * Si los workers no están disponibles, se genera en el hilo principal.
 */
function generateAll(specs: StoneOptions[], onDone: () => void): Promise<StoneMaps[]> {
  const results: StoneMaps[] = new Array(specs.length);
  const poolSize = Math.max(1, Math.min(specs.length, (navigator.hardwareConcurrency || 4) - 1, 4));
  let workers: Worker[];
  try {
    workers = Array.from({ length: poolSize }, () => new Worker(new URL('./stone.worker.ts', import.meta.url), { type: 'module' }));
  } catch {
    return (async () => {
      for (let i = 0; i < specs.length; i++) {
        results[i] = generateStone(specs[i] as StoneOptions);
        onDone();
        await new Promise((r) => setTimeout(r, 0));
      }
      return results;
    })();
  }
  return new Promise((resolve, reject) => {
    let next = 0;
    let finished = 0;
    const feed = (w: Worker) => {
      if (next >= specs.length) {
        w.terminate();
        return;
      }
      const id = next++;
      w.postMessage({ id, opts: specs[id] });
    };
    for (const w of workers) {
      w.onmessage = (e: MessageEvent<{ id: number; maps: StoneMaps }>) => {
        results[e.data.id] = e.data.maps;
        onDone();
        if (++finished === specs.length) resolve(results);
        feed(w);
      };
      w.onerror = (e) => reject(e);
      feed(w);
    }
  });
}

/** Paletas: piedra caliza gris-beige, algo fría; mortero oscuro terroso. */
const WALL_PALETTE: RGB[] = [
  [134, 128, 116],
  [122, 119, 112],
  [142, 130, 108],
  [112, 106, 98],
];
const FLOOR_PALETTE: RGB[] = [
  [116, 110, 100],
  [104, 100, 94],
  [124, 114, 98],
];
const CEIL_PALETTE: RGB[] = [
  [92, 88, 82],
  [84, 80, 76],
];

/**
 * Genera los materiales de la mazmorra. La piedra se talla en Web Workers
 * (~0,6 s por textura de 1024 px, en paralelo) mientras se muestra el menú.
 */
export async function createDungeonMaterials(
  quality: Quality = 'high',
  onProgress?: (done: number, total: number) => void,
): Promise<DungeonMaterials> {
  const size = quality === 'high' ? 1024 : 512;
  const wallVariants = quality === 'high' ? 3 : 2;

  const wallSpecs: StoneOptions[] = Array.from({ length: wallVariants }, (_, v) => ({
    width: size,
    height: size,
    seed: 101 + v * 37,
    // Hileras de arriba a abajo; la inferior (zócalo) más alta.
    rows: [0.17, 0.2, 0.19, 0.2, 0.24].map((r, i) => r * (0.92 + ((v * 7 + i * 13) % 10) / 60)),
    blockWidth: [0.26, 0.58],
    joint: 7 * (size / 1024),
    palette: WALL_PALETTE,
    mortar: [62, 57, 50],
    grimeBottom: 0.55,
    streaks: 0.35,
    moss: 0.35,
    normalStrength: 13,
    roughness: [0.62, 0.95],
    wetness: 0.55,
    crackChance: 0.25,
  }));
  const floorSpecs: StoneOptions[] = [0, 1].map((v) => ({
    width: size,
    height: size,
    seed: 501 + v * 53,
    rows: v === 0 ? [0.36, 0.3, 0.34] : [0.5, 0.5],
    blockWidth: v === 0 ? [0.28, 0.5] : [0.4, 0.62],
    joint: 9 * (size / 1024),
    palette: FLOOR_PALETTE,
    mortar: [50, 45, 38],
    grimeBottom: 0,
    streaks: 0,
    moss: 0.2,
    normalStrength: 10,
    roughness: [0.55, 0.92],
    wetness: 0,
    crackChance: 0.2,
  }));
  const ceilSpec: StoneOptions = {
    width: size / 2,
    height: size / 2,
    seed: 901,
    rows: [0.25, 0.25, 0.25, 0.25],
    blockWidth: [0.3, 0.55],
    joint: 6 * (size / 1024),
    palette: CEIL_PALETTE,
    mortar: [28, 26, 23],
    grimeBottom: 0,
    streaks: 0.2,
    moss: 0,
    normalStrength: 6,
    roughness: [0.75, 0.98],
    wetness: 0.2,
    crackChance: 0.2,
  };

  const specs = [...wallSpecs, ...floorSpecs, ceilSpec];
  let done = 0;
  onProgress?.(0, specs.length);
  const maps = await generateAll(specs, () => onProgress?.(++done, specs.length));
  const walls = maps.slice(0, wallVariants).map((m) => stoneMaterial(m, 0.055, quality));
  const floors = maps.slice(wallVariants, wallVariants + 2).map((m) => stoneMaterial(m, 0.04, quality));
  const ceiling = stoneMaterial(maps[maps.length - 1] as StoneMaps, 0.05, quality);

  const doorTex = woodDoor(512, 57);
  const door = new THREE.MeshStandardMaterial({
    map: doorTex.map, bumpMap: doorTex.bumpMap, bumpScale: 2.5, roughness: 0.8, metalness: 0.05,
  });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.45, metalness: 0.85 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2f1a, roughness: 0.85, metalness: 0 });
  const floor0 = floors[0] as THREE.MeshStandardMaterial;
  const floorFlat = floor0.clone();
  floorFlat.displacementMap = null;
  floorFlat.displacementScale = 0;
  // La placa es una losa suelta: mismos mapas que el suelo, sin desplazamiento.
  const plate = new THREE.MeshStandardMaterial({
    map: floor0.map, normalMap: floor0.normalMap, roughnessMap: floor0.roughnessMap,
    roughness: 0.9, color: 0xb0a492, emissive: new THREE.Color(0x000000),
  });
  const pitBottom = new THREE.MeshBasicMaterial({ color: 0x000000 });
  return { quality, walls, floors, floorFlat, ceiling, door, iron, wood, plate, pitBottom };
}
