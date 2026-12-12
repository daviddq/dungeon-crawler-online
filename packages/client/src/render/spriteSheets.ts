// Hojas de sprites de personajes (atlas 4x4 generados con tools/sprites/build_sheets.py).
//
// Filas 0-2: vistas de frente, perfil (mirando a la derecha) y espaldas, con
// columnas reposo · paso A · paso B · ataque. Fila 3: acciones vistas de
// frente, cuyo orden depende del personaje (ver `actions`).
import * as THREE from 'three';
import type { CharacterClass, EnemyType } from '@dungeon/shared';

export type SheetView = 'front' | 'side' | 'back';
export type SheetPose = 'idle' | 'walkA' | 'walkB' | 'attack';
export type SheetAction = 'windup' | 'block' | 'cast' | 'hurt' | 'dying' | 'dead';

export const SHEET_COLS = 4;
export const SHEET_ROWS = 4;
/** Proporción de la celda (ancho / alto), igual que en tools/sprites/sheets.json. */
export const CELL_ASPECT = 512 / 768;
/** Altura de los pies dentro de la celda, medida desde abajo (1 - feetY). */
export const CELL_FEET = 0.03;
/** Fracción de la celda que ocupa una figura de pie. */
const CELL_STAND = 0.74;

export interface SheetDef {
  url: string;
  /** Altura en mundo de la figura de pie (la celda es mayor: deja sitio a armas alzadas). */
  standHeight: number;
  /** Celda [fila, columna] de cada acción disponible. */
  actions: Partial<Record<SheetAction, readonly [number, number]>>;
}

const VIEW_ROW: Record<SheetView, number> = { front: 0, side: 1, back: 2 };
const POSE_COL: Record<SheetPose, number> = { idle: 0, walkA: 1, walkB: 2, attack: 3 };

const url = (name: string) => `${import.meta.env.BASE_URL}sprites/${name}.webp`;

const ENEMY_ACTIONS: SheetDef['actions'] = { windup: [3, 0], hurt: [3, 1], dying: [3, 2], dead: [3, 3] };
const enemySheet = (name: string, standHeight: number): SheetDef => ({ url: url(name), standHeight, actions: ENEMY_ACTIONS });

// standHeight es la altura de mundo de la figura de referencia de la hoja
// (ver refHeight en tools/sprites/sheets.json): la rata mide 0,5 × 1,5 = 0,75 m.
const ENEMY_SHEETS: Partial<Record<EnemyType, SheetDef>> = {
  SKELETON: enemySheet('skeleton', 1.68),
  RAT: enemySheet('rat', 1.5),
  OGRE: enemySheet('ogre', 1.94),
  CULTIST: enemySheet('cultist', 1.7),
};

/** Clases jugables: fila de acciones = bloquear · lanzar (hacha/hechizo/disparo/luz) · recibir golpe · caído. */
const CLASS_ACTIONS: SheetDef['actions'] = { block: [3, 0], cast: [3, 1], hurt: [3, 2], dead: [3, 3] };
const classSheet = (name: string, standHeight: number): SheetDef => ({ url: url(name), standHeight, actions: CLASS_ACTIONS });

const CLASS_SHEETS: Partial<Record<CharacterClass, SheetDef>> = {
  WARRIOR: classSheet('warrior', 1.72),
  MAGE: classSheet('mage', 1.7),
  RANGER: classSheet('ranger', 1.64),
  CLERIC: classSheet('cleric', 1.74),
};

export function sheetFor(e: { kind: string; enemyType?: EnemyType; characterClass?: CharacterClass }): SheetDef | null {
  if (e.kind === 'ENEMY') return (e.enemyType && ENEMY_SHEETS[e.enemyType]) || null;
  return (e.characterClass && CLASS_SHEETS[e.characterClass]) || null;
}

/** Tamaño en mundo del sprite (la celda completa). */
export function sheetWorldSize(def: SheetDef): { w: number; h: number } {
  const h = def.standHeight / CELL_STAND;
  return { w: h * CELL_ASPECT, h };
}

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();

/** Textura base compartida del atlas (se descarga una vez). */
export function sheetTexture(def: SheetDef): THREE.Texture {
  let tex = cache.get(def.url);
  if (!tex) {
    tex = loader.load(def.url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    cache.set(def.url, tex);
  }
  return tex;
}

export function preloadSheets(): void {
  for (const def of [...Object.values(ENEMY_SHEETS), ...Object.values(CLASS_SHEETS)]) if (def) sheetTexture(def);
}

export function isSheetLoaded(tex: THREE.Texture): boolean {
  const img = tex.image as HTMLImageElement | undefined;
  return !!img && img.complete && img.naturalWidth > 0;
}

/** Celda de una pose direccional. */
export function poseCell(view: SheetView, pose: SheetPose): [number, number] {
  return [VIEW_ROW[view], POSE_COL[pose]];
}

/** Ajusta offset/repeat de `tex` (un clon por entidad) para mostrar una celda. */
export function showCell(tex: THREE.Texture, row: number, col: number, flip: boolean): void {
  const rx = 1 / SHEET_COLS;
  const ry = 1 / SHEET_ROWS;
  tex.repeat.set(flip ? -rx : rx, ry);
  tex.offset.set(flip ? (col + 1) * rx : col * rx, 1 - (row + 1) * ry);
}
