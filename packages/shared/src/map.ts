import type { Direction, Door, DungeonMap, DungeonMapData, Tile, TileType } from './types.js';
import { DIRECTIONS } from './types.js';
import { opposite, step } from './direction.js';

const CHAR_TO_TILE: Record<string, TileType> = { '#': 'WALL', '.': 'FLOOR', O: 'PIT' };

export class MapValidationError extends Error {}

function isDirection(v: unknown): v is Direction {
  return typeof v === 'string' && (DIRECTIONS as readonly string[]).includes(v);
}

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

/**
 * Valida un `map_data` de origen no confiable (JSON importado, fila de
 * base de datos, editor) y lo devuelve tipado. Lanza MapValidationError si falla.
 */
export function validateDungeonData(raw: unknown): DungeonMapData {
  const fail = (msg: string): never => {
    throw new MapValidationError(msg);
  };
  if (typeof raw !== 'object' || raw === null) fail('map_data debe ser un objeto');
  const d = raw as Record<string, unknown>;
  if (!isInt(d.width) || !isInt(d.height) || d.width < 3 || d.height < 3 || d.width > 64 || d.height > 64) {
    fail('width/height inválidos (3..64)');
  }
  const width = d.width as number;
  const height = d.height as number;
  if (!Array.isArray(d.rows) || d.rows.length !== height) fail('rows debe tener `height` filas');
  for (const row of d.rows as unknown[]) {
    if (typeof row !== 'string' || row.length !== width) fail('cada fila debe tener `width` caracteres');
    for (const ch of row as string) if (!(ch in CHAR_TO_TILE)) fail(`carácter de casilla desconocido: "${ch}"`);
  }
  const spawn = d.spawn as Record<string, unknown> | undefined;
  if (!spawn || !isInt(spawn.x) || !isInt(spawn.y) || !isDirection(spawn.facing)) fail('spawn inválido');
  const checkXY = (o: Record<string, unknown>, what: string) => {
    if (!isInt(o.x) || !isInt(o.y) || o.x < 0 || o.y < 0 || o.x >= width || o.y >= height) {
      fail(`${what}: coordenadas fuera del mapa`);
    }
  };
  for (const key of ['torches', 'levers', 'plates', 'doors', 'traps', 'enemies'] as const) {
    const list = d[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) fail(`${key} debe ser un array`);
    for (const item of list as Record<string, unknown>[]) {
      if (typeof item !== 'object' || item === null) fail(`${key}: elemento inválido`);
      checkXY(item, key);
      if ((key === 'torches' || key === 'levers') && !isDirection(item.face)) fail(`${key}: face inválido`);
      if (key === 'enemies' && (!isDirection(item.facing) || item.type !== 'SKELETON')) fail('enemies: tipo u orientación inválidos');
      if (key === 'traps' && item.type !== 'SPIKES') fail('traps: tipo inválido');
      if (key === 'doors' && item.lockedBy !== undefined) {
        if (!Array.isArray(item.lockedBy) || item.lockedBy.some((t) => typeof t !== 'string')) fail('doors: lockedBy inválido');
      }
    }
  }
  if (d.exit !== undefined) checkXY(d.exit as Record<string, unknown>, 'exit');
  return raw as DungeonMapData;
}

/** Construye la estructura de casillas a partir de los datos serializados. */
export function parseDungeon(data: DungeonMapData): DungeonMap {
  const tiles: Tile[][] = [];
  for (let y = 0; y < data.height; y++) {
    const row: Tile[] = [];
    const src = data.rows[y] ?? '';
    for (let x = 0; x < data.width; x++) {
      row.push({ x, y, type: CHAR_TO_TILE[src[x] ?? '#'] ?? 'WALL' });
    }
    tiles.push(row);
  }
  const map: DungeonMap = {
    name: data.name,
    width: data.width,
    height: data.height,
    tiles,
    doors: new Map(),
    spawn: { ...data.spawn },
    exit: data.exit ? { ...data.exit } : null,
    plateIds: [],
    leverIds: [],
  };

  for (const t of data.torches ?? []) {
    const tile = getTile(map, t.x, t.y);
    if (tile?.type === 'WALL') tile.wall = { ...tile.wall, hasTorch: true, torchFace: t.face };
  }
  for (const l of data.levers ?? []) {
    const tile = getTile(map, l.x, l.y);
    if (tile?.type === 'WALL') {
      tile.wall = { ...tile.wall, leverId: l.id, leverFace: l.face, targetId: l.targetId };
      map.leverIds.push(l.id);
    }
  }
  for (const p of data.plates ?? []) {
    const tile = getTile(map, p.x, p.y);
    if (tile?.type === 'FLOOR') {
      tile.floor = { ...tile.floor, plateId: p.id, targetId: p.targetId, plateMode: p.mode ?? 'HOLD' };
      map.plateIds.push(p.id);
    }
  }
  for (const tr of data.traps ?? []) {
    const tile = getTile(map, tr.x, tr.y);
    if (tile?.type === 'FLOOR') tile.floor = { ...tile.floor, trapType: tr.type };
  }
  for (const dd of data.doors ?? []) {
    const tile = getTile(map, dd.x, dd.y);
    if (tile?.type !== 'FLOOR') continue;
    const door: Door = {
      id: dd.id,
      x: dd.x,
      y: dd.y,
      isOpen: dd.isOpen ?? false,
      kind: dd.kind ?? 'DOOR',
      ...(dd.lockedBy && dd.lockedBy.length > 0 ? { lockedBy: [...dd.lockedBy] } : {}),
    };
    tile.door = door;
    map.doors.set(door.id, door);
  }
  if (map.exit) {
    const tile = getTile(map, map.exit.x, map.exit.y);
    if (tile?.type === 'FLOOR') tile.floor = { ...tile.floor, isExit: true };
  }
  return map;
}

export function inBounds(map: DungeonMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < map.width && y < map.height;
}

export function getTile(map: DungeonMap, x: number, y: number): Tile | undefined {
  return map.tiles[y]?.[x];
}

export function isWall(map: DungeonMap, x: number, y: number): boolean {
  const t = getTile(map, x, y);
  return !t || t.type === 'WALL';
}

/** Casilla de muro que hay delante de (x,y) mirando a `dir`, si existe. */
export function wallFeatureInFront(map: DungeonMap, x: number, y: number, dir: Direction) {
  const f = step(x, y, dir);
  const tile = getTile(map, f.x, f.y);
  if (!tile || tile.type !== 'WALL' || !tile.wall) return null;
  // La palanca debe estar en la cara que mira hacia nosotros.
  return { tile, facesUs: tile.wall.leverFace === opposite(dir) };
}

/** ¿Bloquea la vista / proyectiles la casilla? */
export function blocksSight(map: DungeonMap, x: number, y: number): boolean {
  const t = getTile(map, x, y);
  if (!t || t.type === 'WALL') return true;
  return !!t.door && !t.door.isOpen && t.door.kind === 'DOOR';
}
