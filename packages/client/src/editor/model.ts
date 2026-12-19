// Editing operations on a DungeonMapData (they mutate the map they receive).
// No DOM: the UI lives in main.ts and the drawing in draw.ts.
import {
  DIRECTIONS,
  defaultWallSlide,
  ENEMY_TYPES,
  KEY_COLORS,
  MAX_MAP_SIZE,
  parseCondition,
  step,
  type Direction,
  type DungeonMapData,
  type EnemyType,
  type KeyColor,
} from '@dungeon/shared';

export type Tool =
  | 'WALL'
  | 'FLOOR'
  | 'PIT'
  | 'SPAWN'
  | 'EXIT'
  | 'TORCH'
  | 'LEVER'
  | 'PLATE'
  | 'DOOR'
  | 'SPIKES'
  | 'ENEMY'
  | 'CHEST'
  | 'ITEM'
  | 'LINK'
  | 'SELECT'
  | 'ERASE';

/** Tools that paint tiles (they support dragging). */
export const PAINT_TOOLS: readonly Tool[] = ['WALL', 'FLOOR', 'PIT'];
/** Tools that support freehand strokes and shapes (rectangle, outline). */
export const SHAPE_TOOLS: readonly Tool[] = [...PAINT_TOOLS, 'ERASE'];

/** Paint shape: freehand, filled rectangle or just its outline. */
export type PaintShape = 'FREE' | 'RECT' | 'OUTLINE';
export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Tiles of a rectangle between two corners (in any order), filled or just the border. */
export function rectCells(r: CellRect, outline: boolean): { x: number; y: number }[] {
  const [xa, xb] = r.x0 <= r.x1 ? [r.x0, r.x1] : [r.x1, r.x0];
  const [ya, yb] = r.y0 <= r.y1 ? [r.y0, r.y1] : [r.y1, r.y0];
  const out: { x: number; y: number }[] = [];
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      if (!outline || x === xa || x === xb || y === ya || y === yb) out.push({ x, y });
    }
  }
  return out;
}

/** Variants ("brushes") of the tools that place things of several types. */
export type DoorBrush = 'DOOR' | 'PORTCULLIS' | 'WALL';
export type ItemBrush = 'GOLD' | 'POTION' | `KEY_${KeyColor}`;
export interface Brushes {
  DOOR: DoorBrush;
  ENEMY: EnemyType;
  ITEM: ItemBrush;
}
export const DEFAULT_BRUSHES: Brushes = { DOOR: 'DOOR', ENEMY: 'SKELETON', ITEM: 'GOLD' };
export const ITEM_BRUSHES: readonly ItemBrush[] = ['GOLD', 'POTION', ...KEY_COLORS.map((c) => `KEY_${c}` as const)];

export const MIN_SIZE = 5;
/** The same maximum as the rules: the game draws large maps in chunks. */
export const MAX_SIZE = MAX_MAP_SIZE;

export type SelectionKind = 'door' | 'lever' | 'plate' | 'chest' | 'item' | 'enemy';
export interface Selection {
  kind: SelectionKind;
  id: string;
}

export interface EditResult {
  changed: boolean;
  /** Object selected after the action (undefined = unchanged; null = none). */
  select?: Selection | null;
  message?: string;
}

const CW: Record<Direction, Direction> = { N: 'E', E: 'S', S: 'W', W: 'N' };

type Lists = Required<Pick<DungeonMapData, 'torches' | 'levers' | 'plates' | 'doors' | 'traps' | 'enemies' | 'chests' | 'items'>>;

export function newMap(width = 12, height = 12, name = 'New dungeon'): DungeonMapData {
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let r = '';
    for (let x = 0; x < width; x++) r += x === 0 || y === 0 || x === width - 1 || y === height - 1 ? '#' : '.';
    rows.push(r);
  }
  return {
    version: 1,
    name,
    width,
    height,
    rows,
    spawn: { x: 1, y: 1, facing: 'S' },
    torches: [],
    levers: [],
    plates: [],
    doors: [],
    traps: [],
    exit: { x: width - 2, y: height - 2 },
    enemies: [],
    chests: [],
    items: [],
  };
}

export const tileAt = (m: DungeonMapData, x: number, y: number): string => m.rows[y]?.[x] ?? '#';
export const isFloor = (m: DungeonMapData, x: number, y: number) => tileAt(m, x, y) === '.';
const isWall = (m: DungeonMapData, x: number, y: number) => x >= 0 && y >= 0 && x < m.width && y < m.height && tileAt(m, x, y) === '#';
const at = (x: number, y: number) => (o: { x: number; y: number }) => o.x === x && o.y === y;

/** Faces of a wall that look onto floor (where a torch or lever can go). */
export function validFaces(m: DungeonMapData, x: number, y: number): Direction[] {
  return DIRECTIONS.filter((d) => {
    const n = step(x, y, d);
    return isFloor(m, n.x, n.y);
  });
}

export function ensureLists(m: DungeonMapData): Lists {
  m.torches ??= [];
  m.levers ??= [];
  m.plates ??= [];
  m.doors ??= [];
  m.traps ??= [];
  m.enemies ??= [];
  m.chests ??= [];
  m.items ??= [];
  return m as Lists;
}

export function nextId(m: DungeonMapData, prefix: string): string {
  const used = new Set(
    [...(m.levers ?? []), ...(m.plates ?? []), ...(m.doors ?? []), ...(m.enemies ?? []), ...(m.chests ?? []), ...(m.items ?? [])].map((o) => o.id),
  );
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** Is there a "floor" object that prevents placing another floor object here? */
function floorOccupant(m: DungeonMapData, x: number, y: number): string | null {
  if (m.spawn.x === x && m.spawn.y === y) return 'the entrance';
  if (m.exit && m.exit.x === x && m.exit.y === y) return 'the exit';
  if ((m.plates ?? []).some(at(x, y))) return 'a plate';
  if ((m.doors ?? []).some(at(x, y))) return 'a door';
  if ((m.traps ?? []).some(at(x, y))) return 'a trap';
  if ((m.chests ?? []).some(at(x, y))) return 'a chest';
  if ((m.items ?? []).some(at(x, y))) return 'an item';
  return null;
}

/** Removes a trigger from every door that depends on it. */
function removeTrigger(m: DungeonMapData, id: string): void {
  for (const d of m.doors ?? []) {
    if (!d.lockedBy) continue;
    d.lockedBy = d.lockedBy.filter((c) => parseCondition(c).id !== id);
    if (d.lockedBy.length === 0) {
      delete d.lockedBy;
      delete d.logic;
    }
  }
}

/** Selectable object on a tile (levers, on their wall). */
export function objectAt(m: DungeonMapData, x: number, y: number): Selection | null {
  const find = (kind: SelectionKind, list: { id: string; x: number; y: number }[] | undefined) => {
    const o = (list ?? []).find(at(x, y));
    return o ? { kind, id: o.id } : null;
  };
  return (
    find('door', m.doors) ??
    find('plate', m.plates) ??
    find('chest', m.chests) ??
    find('item', m.items) ??
    find('enemy', m.enemies) ??
    find('lever', m.levers)
  );
}

/** Does the selected object still exist? */
export function selectionExists(m: DungeonMapData, sel: Selection | null): boolean {
  if (!sel) return false;
  const lists: Record<SelectionKind, { id: string }[] | undefined> = {
    door: m.doors,
    lever: m.levers,
    plate: m.plates,
    chest: m.chests,
    item: m.items,
    enemy: m.enemies,
  };
  return (lists[sel.kind] ?? []).some((o) => o.id === sel.id);
}

/** Deletes the selected object (and its links if it is a trigger). */
export function removeObject(m: DungeonMapData, sel: Selection): boolean {
  const l = ensureLists(m);
  const lists: Record<SelectionKind, { id: string }[]> = {
    door: l.doors,
    lever: l.levers,
    plate: l.plates,
    chest: l.chests,
    item: l.items,
    enemy: l.enemies,
  };
  const list = lists[sel.kind];
  const i = list.findIndex((o) => o.id === sel.id);
  if (i < 0) return false;
  list.splice(i, 1);
  removeTrigger(m, sel.id);
  return true;
}

/** Removes or repositions whatever no longer fits after changing tiles or the size. */
export function cleanup(m: DungeonMapData): void {
  const l = ensureLists(m);
  const inside = (o: { x: number; y: number }) => o.x >= 0 && o.y >= 0 && o.x < m.width && o.y < m.height;
  const fixFace = <T extends { x: number; y: number; face: Direction }>(o: T): boolean => {
    if (!inside(o) || !isWall(m, o.x, o.y)) return false;
    const faces = validFaces(m, o.x, o.y);
    if (faces.length === 0) return false;
    if (!faces.includes(o.face)) o.face = faces[0] as Direction;
    return true;
  };
  m.torches = l.torches.filter(fixFace);
  const keptLevers = l.levers.filter(fixFace);
  for (const lv of l.levers) if (!keptLevers.includes(lv)) removeTrigger(m, lv.id);
  m.levers = keptLevers;
  const onFloor = (o: { x: number; y: number }) => inside(o) && isFloor(m, o.x, o.y);
  const keptPlates = l.plates.filter(onFloor);
  for (const p of l.plates) if (!keptPlates.includes(p)) removeTrigger(m, p.id);
  m.plates = keptPlates;
  m.doors = l.doors.filter(onFloor);
  m.traps = l.traps.filter(onFloor);
  m.enemies = l.enemies.filter(onFloor);
  m.chests = l.chests.filter(onFloor);
  m.items = l.items.filter(onFloor);
  if (m.exit && !onFloor(m.exit)) delete m.exit;
}

function setTile(m: DungeonMapData, x: number, y: number, ch: string): EditResult {
  if (tileAt(m, x, y) === ch) return { changed: false };
  if (ch !== '.' && m.spawn.x === x && m.spawn.y === y) return { changed: false, message: 'The entrance must be on floor: move it first.' };
  const row = m.rows[y] as string;
  m.rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
  cleanup(m);
  return { changed: true };
}

/** Cycle of a torch/lever: new → next valid face → … → remove. */
function cycleWallObject<T extends { x: number; y: number; face: Direction }>(
  m: DungeonMapData,
  list: T[],
  x: number,
  y: number,
  create: (face: Direction) => T,
  onRemove?: (o: T) => void,
): { changed: boolean; message?: string; object?: T } {
  if (!isWall(m, x, y)) return { changed: false, message: 'It goes on a wall facing a floor tile.' };
  const faces = validFaces(m, x, y);
  if (faces.length === 0) return { changed: false, message: 'That wall does not face any floor.' };
  const existing = list.find(at(x, y));
  if (!existing) {
    const o = create(faces[0] as Direction);
    list.push(o);
    return { changed: true, object: o };
  }
  const i = faces.indexOf(existing.face);
  if (i >= 0 && i < faces.length - 1) {
    existing.face = faces[i + 1] as Direction;
    return { changed: true, object: existing };
  }
  list.splice(list.indexOf(existing), 1);
  onRemove?.(existing);
  return { changed: true };
}

/** Shared check for placing a new floor object. */
function canPlaceOnFloor(m: DungeonMapData, x: number, y: number, what: string): string | null {
  if (!isFloor(m, x, y)) return `${what} must go on floor.`;
  const occ = floorOccupant(m, x, y);
  return occ ? `Already occupied by ${occ}.` : null;
}

/**
 * Link between a trigger and a door. Each click advances the cycle:
 * no link → must be active → must be INACTIVE ("!id") → no link.
 */
export function cycleLink(m: DungeonMapData, doorId: string, triggerId: string): EditResult {
  const l = ensureLists(m);
  const door = l.doors.find((d) => d.id === doorId);
  if (!door) return { changed: false, message: 'Choose a door first.' };
  if (door.key) return { changed: false, message: 'This door has a lock. Switch it to “Mechanisms” in the inspector to link it.' };
  const conds = [...(door.lockedBy ?? [])];
  const i = conds.findIndex((c) => parseCondition(c).id === triggerId);
  let message: string;
  if (i < 0) {
    conds.push(triggerId);
    message = 'Linked: the door needs this trigger ACTIVE.';
  } else if (!(conds[i] as string).startsWith('!')) {
    conds[i] = `!${triggerId}`;
    message = 'Inverted: the door needs this trigger INACTIVE (e.g. it closes when the plate is stepped on).';
  } else {
    conds.splice(i, 1);
    message = 'Link removed.';
  }
  if (conds.length > 0) door.lockedBy = conds;
  else {
    delete door.lockedBy;
    delete door.logic;
  }
  delete door.isOpen;
  // targetId is informational: it points to the last linked door.
  const trigger = l.levers.find((t) => t.id === triggerId) ?? l.plates.find((t) => t.id === triggerId);
  if (trigger) trigger.targetId = conds.some((c) => parseCondition(c).id === triggerId) ? door.id : '';
  return { changed: true, message };
}

export function applyTool(
  m: DungeonMapData,
  tool: Tool,
  x: number,
  y: number,
  selected: Selection | null,
  brushes: Brushes = DEFAULT_BRUSHES,
): EditResult {
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return { changed: false };
  const l = ensureLists(m);
  switch (tool) {
    case 'WALL':
      return setTile(m, x, y, '#');
    case 'FLOOR':
      return setTile(m, x, y, '.');
    case 'PIT':
      return setTile(m, x, y, 'O');
    case 'SPAWN': {
      if (m.spawn.x === x && m.spawn.y === y) {
        m.spawn.facing = CW[m.spawn.facing];
        return { changed: true };
      }
      if (!isFloor(m, x, y)) return { changed: false, message: 'The entrance goes on floor.' };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Already occupied by ${occ}.` };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'There is an enemy there.' };
      m.spawn = { x, y, facing: m.spawn.facing };
      return { changed: true };
    }
    case 'EXIT': {
      if (!isFloor(m, x, y)) return { changed: false, message: 'The exit goes on floor.' };
      if (m.exit && m.exit.x === x && m.exit.y === y) return { changed: false };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Already occupied by ${occ}.` };
      m.exit = { x, y };
      return { changed: true };
    }
    case 'TORCH': {
      const r = cycleWallObject(m, l.torches, x, y, (face) => ({ x, y, face }));
      return { changed: r.changed, ...(r.message ? { message: r.message } : {}) };
    }
    case 'LEVER': {
      const r = cycleWallObject(
        m,
        l.levers,
        x,
        y,
        (face) => ({ id: nextId(m, 'lever'), x, y, face, targetId: '' }),
        (lv) => removeTrigger(m, lv.id),
      );
      return {
        changed: r.changed,
        ...(r.message ? { message: r.message } : {}),
        ...(r.changed ? { select: r.object ? { kind: 'lever' as const, id: r.object.id } : null } : {}),
      };
    }
    case 'PLATE': {
      const p = l.plates.find(at(x, y));
      if (p) return { changed: false, select: { kind: 'plate', id: p.id } };
      const bad = canPlaceOnFloor(m, x, y, 'A plate');
      if (bad) return { changed: false, message: bad };
      const id = nextId(m, 'plate');
      l.plates.push({ id, x, y, targetId: '', mode: 'HOLD' });
      return { changed: true, select: { kind: 'plate', id } };
    }
    case 'DOOR': {
      const d = l.doors.find(at(x, y));
      if (d) return { changed: false, select: { kind: 'door', id: d.id } };
      const bad = canPlaceOnFloor(m, x, y, 'A door');
      if (bad) return { changed: false, message: `${bad} Better in a gap between walls.` };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'There is an enemy there.' };
      const id = nextId(m, brushes.DOOR === 'PORTCULLIS' ? 'gate' : brushes.DOOR === 'WALL' ? 'wall' : 'door');
      l.doors.push({ id, x, y, kind: brushes.DOOR, ...(brushes.DOOR === 'WALL' ? { slide: defaultWallSlide(m, x, y) } : {}) });
      return { changed: true, select: { kind: 'door', id } };
    }
    case 'SPIKES': {
      const t = l.traps.find(at(x, y));
      if (t) {
        l.traps.splice(l.traps.indexOf(t), 1);
        return { changed: true };
      }
      const bad = canPlaceOnFloor(m, x, y, 'A trap');
      if (bad) return { changed: false, message: bad };
      l.traps.push({ x, y, type: 'SPIKES' });
      return { changed: true };
    }
    case 'ENEMY': {
      const e = l.enemies.find(at(x, y));
      if (e) {
        e.facing = CW[e.facing];
        return { changed: true, select: { kind: 'enemy', id: e.id } };
      }
      if (!isFloor(m, x, y)) return { changed: false, message: 'Enemies go on floor.' };
      if (m.spawn.x === x && m.spawn.y === y) return { changed: false, message: 'Not on the entrance.' };
      if (l.doors.some(at(x, y))) return { changed: false, message: 'Not on a door.' };
      if (l.chests.some(at(x, y))) return { changed: false, message: 'Not on top of a chest.' };
      const type = ENEMY_TYPES.includes(brushes.ENEMY) ? brushes.ENEMY : 'SKELETON';
      const id = nextId(m, type.toLowerCase());
      l.enemies.push({ id, type, x, y, facing: 'S' });
      return { changed: true, select: { kind: 'enemy', id } };
    }
    case 'CHEST': {
      const c = l.chests.find(at(x, y));
      if (c) {
        c.facing = CW[c.facing];
        return { changed: true, select: { kind: 'chest', id: c.id } };
      }
      const bad = canPlaceOnFloor(m, x, y, 'A chest');
      if (bad) return { changed: false, message: bad };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'There is an enemy there.' };
      const id = nextId(m, 'chest');
      l.chests.push({ id, x, y, facing: 'S', gold: 50 });
      return { changed: true, select: { kind: 'chest', id } };
    }
    case 'ITEM': {
      const it = l.items.find(at(x, y));
      if (it) return { changed: false, select: { kind: 'item', id: it.id } };
      const bad = canPlaceOnFloor(m, x, y, 'An item');
      if (bad) return { changed: false, message: bad };
      const b = brushes.ITEM;
      const id = nextId(m, b.startsWith('KEY_') ? 'key' : b === 'POTION' ? 'potion' : 'gold');
      if (b === 'GOLD') l.items.push({ id, x, y, type: 'GOLD', amount: 25 });
      else if (b === 'POTION') l.items.push({ id, x, y, type: 'POTION' });
      else l.items.push({ id, x, y, type: 'KEY', key: b.slice(4) as KeyColor });
      return { changed: true, select: { kind: 'item', id } };
    }
    case 'SELECT':
      return { changed: false, select: objectAt(m, x, y) };
    case 'LINK': {
      const door = l.doors.find(at(x, y));
      if (door) return { changed: false, select: selected?.kind === 'door' && selected.id === door.id ? null : { kind: 'door', id: door.id } };
      const trigger = l.levers.find(at(x, y)) ?? l.plates.find(at(x, y));
      if (!trigger) return { changed: false, message: 'Choose a door, then the levers or plates that control it.' };
      if (selected?.kind !== 'door') return { changed: false, message: 'Choose a door first.' };
      return cycleLink(m, selected.id, trigger.id);
    }
    case 'ERASE': {
      for (const list of [l.torches, l.traps] as { x: number; y: number }[][]) {
        const i = list.findIndex(at(x, y));
        if (i >= 0) {
          list.splice(i, 1);
          return { changed: true };
        }
      }
      for (const list of [l.levers, l.plates, l.doors, l.chests, l.items, l.enemies] as { id: string; x: number; y: number }[][]) {
        const i = list.findIndex(at(x, y));
        if (i >= 0) {
          const [o] = list.splice(i, 1);
          if (o) removeTrigger(m, o.id);
          return { changed: true, ...(o?.id === selected?.id ? { select: null } : {}) };
        }
      }
      if (m.exit && m.exit.x === x && m.exit.y === y) {
        delete m.exit;
        return { changed: true };
      }
      return { changed: false };
    }
  }
}

/** Resizes keeping the top-left corner; new area is wall. */
export function resize(m: DungeonMapData, width: number, height: number): void {
  width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(width)));
  height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(height)));
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let r = '';
    for (let x = 0; x < width; x++) r += x < m.width && y < m.height ? tileAt(m, x, y) : '#';
    rows.push(r);
  }
  m.rows = rows;
  m.width = width;
  m.height = height;
  if (m.spawn.x >= width || m.spawn.y >= height) {
    m.spawn = { x: 1, y: 1, facing: m.spawn.facing };
    const row = m.rows[1] as string;
    m.rows[1] = row.slice(0, 1) + '.' + row.slice(2);
  }
  cleanup(m);
}
