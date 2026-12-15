import type { Direction, Door, DoorLogic, DungeonMap, DungeonMapData, Tile, TileType } from './types.js';
import { DIRECTIONS, DOOR_KINDS, ENEMY_TYPES, ITEM_TYPES, KEY_COLORS, PLATE_FILTERS } from './types.js';
import { opposite, step } from './direction.js';

const CHAR_TO_TILE: Record<string, TileType> = { '#': 'WALL', '.': 'FLOOR', O: 'PIT' };

export class MapValidationError extends Error {}

function isDirection(v: unknown): v is Direction {
  return typeof v === 'string' && (DIRECTIONS as readonly string[]).includes(v);
}

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function oneOf(list: readonly string[], v: unknown): boolean {
  return typeof v === 'string' && list.includes(v);
}

/** Límites de los temporizadores de palancas y placas (segundos). */
export const MIN_TIMER_S = 1;
export const MAX_TIMER_S = 120;
/** Oro máximo de un cofre o montón. */
export const MAX_GOLD = 9999;
/** Lado mínimo y máximo de una mazmorra (casillas). El cliente dibuja el mapa por trozos cercanos. */
export const MIN_MAP_SIZE = 3;
export const MAX_MAP_SIZE = 128;

/** Separa una condición de puerta: "!id" = el disparador debe estar inactivo. */
export function parseCondition(cond: string): { id: string; negated: boolean } {
  return cond.startsWith('!') ? { id: cond.slice(1), negated: true } : { id: cond, negated: false };
}

/** ¿Se cumplen las condiciones de una puerta enlazada con estos disparadores? */
export function conditionsMet(lockedBy: readonly string[], logic: DoorLogic | undefined, triggers: Readonly<Record<string, boolean>>): boolean {
  const ok = (c: string) => {
    const { id, negated } = parseCondition(c);
    return (triggers[id] === true) !== negated;
  };
  return logic === 'ANY' ? lockedBy.some(ok) : lockedBy.every(ok);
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
  const sizeOk = (v: unknown) => isInt(v) && v >= MIN_MAP_SIZE && v <= MAX_MAP_SIZE;
  if (!sizeOk(d.width) || !sizeOk(d.height)) {
    fail(`width/height inválidos (${MIN_MAP_SIZE}..${MAX_MAP_SIZE})`);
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
  const timerOk = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= MIN_TIMER_S && v <= MAX_TIMER_S);
  const goldOk = (v: unknown) => v === undefined || (isInt(v) && v >= 0 && v <= MAX_GOLD);
  for (const key of ['torches', 'levers', 'plates', 'doors', 'traps', 'enemies', 'chests', 'items'] as const) {
    const list = d[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) fail(`${key} debe ser un array`);
    for (const item of list as Record<string, unknown>[]) {
      if (typeof item !== 'object' || item === null) fail(`${key}: elemento inválido`);
      checkXY(item, key);
      if ((key === 'torches' || key === 'levers') && !isDirection(item.face)) fail(`${key}: face inválido`);
      if ((key === 'levers' || key === 'plates') && !timerOk(item.timer)) fail(`${key}: timer inválido (${MIN_TIMER_S}..${MAX_TIMER_S} s)`);
      if (key === 'plates' && item.mode !== undefined && item.mode !== 'HOLD' && item.mode !== 'LATCH') fail('plates: mode inválido');
      if (key === 'plates' && item.by !== undefined && !oneOf(PLATE_FILTERS, item.by)) fail('plates: by inválido');
      if (key === 'enemies' && (!isDirection(item.facing) || !oneOf(ENEMY_TYPES, item.type))) fail('enemies: tipo u orientación inválidos');
      if (key === 'traps' && item.type !== 'SPIKES') fail('traps: tipo inválido');
      if (key === 'doors') {
        if (item.lockedBy !== undefined) {
          if (!Array.isArray(item.lockedBy) || item.lockedBy.some((t) => typeof t !== 'string')) fail('doors: lockedBy inválido');
        }
        if (item.kind !== undefined && !oneOf(DOOR_KINDS, item.kind)) fail('doors: kind inválido');
        if (item.kind === 'WALL' && item.key !== undefined) fail('doors: un muro móvil no admite llave');
        if (item.slide !== undefined && !isDirection(item.slide)) fail('doors: slide inválido');
        if (item.logic !== undefined && item.logic !== 'ALL' && item.logic !== 'ANY') fail('doors: logic inválido');
        if (item.key !== undefined && !oneOf(KEY_COLORS, item.key)) fail('doors: key inválido');
        if (item.isOpen !== undefined && typeof item.isOpen !== 'boolean') fail('doors: isOpen inválido');
      }
      if (key === 'chests') {
        if (!isDirection(item.facing)) fail('chests: facing inválido');
        if (!goldOk(item.gold)) fail(`chests: gold inválido (0..${MAX_GOLD})`);
        if (item.key !== undefined && !oneOf(KEY_COLORS, item.key)) fail('chests: key inválido');
        if (item.potion !== undefined && typeof item.potion !== 'boolean') fail('chests: potion inválido');
      }
      if (key === 'items') {
        if (!oneOf(ITEM_TYPES, item.type)) fail('items: tipo inválido');
        if (!goldOk(item.amount)) fail(`items: amount inválido (0..${MAX_GOLD})`);
        if (item.type === 'KEY' && !oneOf(KEY_COLORS, item.key)) fail('items: llave sin color válido');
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
    chests: new Map(),
    items: new Map(),
  };

  for (const t of data.torches ?? []) {
    const tile = getTile(map, t.x, t.y);
    if (tile?.type === 'WALL') tile.wall = { ...tile.wall, hasTorch: true, torchFace: t.face };
  }
  for (const l of data.levers ?? []) {
    const tile = getTile(map, l.x, l.y);
    if (tile?.type === 'WALL') {
      tile.wall = { ...tile.wall, leverId: l.id, leverFace: l.face, targetId: l.targetId, ...(l.timer ? { leverTimer: l.timer } : {}) };
      map.leverIds.push(l.id);
    }
  }
  for (const p of data.plates ?? []) {
    const tile = getTile(map, p.x, p.y);
    if (tile?.type === 'FLOOR') {
      const mode = p.mode ?? 'HOLD';
      tile.floor = {
        ...tile.floor,
        plateId: p.id,
        targetId: p.targetId,
        plateMode: mode,
        ...(p.by && p.by !== 'ANY' ? { plateBy: p.by } : {}),
        ...(p.timer && mode === 'HOLD' ? { plateTimer: p.timer } : {}),
      };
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
    const lockedBy = dd.lockedBy && dd.lockedBy.length > 0 && !dd.key ? [...dd.lockedBy] : undefined;
    const door: Door = {
      id: dd.id,
      x: dd.x,
      y: dd.y,
      // Enlazadas: estado inicial con todos los disparadores inactivos (así una
      // puerta con "!placa" empieza abierta sin animación). Con cerradura: cerrada.
      // Un muro móvil sin enlaces no se mueve nunca: siempre cerrado.
      isOpen: lockedBy ? conditionsMet(lockedBy, dd.logic, {}) : dd.key || dd.kind === 'WALL' ? false : dd.isOpen ?? false,
      kind: dd.kind ?? 'DOOR',
      ...(lockedBy ? { lockedBy } : {}),
      ...(lockedBy && dd.logic === 'ANY' ? { logic: 'ANY' as const } : {}),
      ...(dd.key ? { key: dd.key } : {}),
      ...(dd.kind === 'WALL' ? { slide: dd.slide ?? defaultWallSlide(data, dd.x, dd.y) } : {}),
    };
    tile.door = door;
    map.doors.set(door.id, door);
  }
  for (const c of data.chests ?? []) {
    const tile = getTile(map, c.x, c.y);
    if (tile?.type !== 'FLOOR') continue;
    tile.floor = { ...tile.floor, chestId: c.id };
    map.chests.set(c.id, {
      id: c.id,
      x: c.x,
      y: c.y,
      facing: c.facing,
      gold: c.gold ?? 0,
      potion: c.potion ?? false,
      ...(c.key ? { key: c.key } : {}),
    });
  }
  for (const it of data.items ?? []) {
    const tile = getTile(map, it.x, it.y);
    if (tile?.type !== 'FLOOR') continue;
    tile.floor = { ...tile.floor, itemId: it.id };
    map.items.set(it.id, {
      id: it.id,
      x: it.x,
      y: it.y,
      type: it.type,
      amount: it.type === 'GOLD' ? it.amount ?? 25 : 0,
      ...(it.type === 'KEY' && it.key ? { key: it.key } : {}),
    });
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

/** ¿Bloquea la vista / proyectiles la casilla? Un muro móvil, también mientras se mueve. */
export function blocksSight(map: DungeonMap, x: number, y: number): boolean {
  const t = getTile(map, x, y);
  if (!t || t.type === 'WALL') return true;
  if (!t.door || t.door.kind === 'PORTCULLIS') return false;
  return !t.door.isOpen || t.door.movingUntil !== undefined;
}

/**
 * Dirección por defecto de un muro móvil: alejándose de su primer vecino
 * abierto (N, E, S, O), es decir, hacia dentro de la roca. 'N' si no tiene.
 */
export function defaultWallSlide(data: Pick<DungeonMapData, 'rows'>, x: number, y: number): Direction {
  for (const d of DIRECTIONS) {
    const n = step(x, y, d);
    const ch = data.rows[n.y]?.[n.x];
    if (ch !== undefined && ch !== '#') return opposite(d);
  }
  return 'N';
}
