// Operaciones de edición sobre un DungeonMapData (mutan el mapa recibido).
// Sin DOM: la interfaz vive en main.ts y el dibujo en draw.ts.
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

/** Herramientas que pintan casillas (admiten arrastrar). */
export const PAINT_TOOLS: readonly Tool[] = ['WALL', 'FLOOR', 'PIT'];
/** Herramientas que admiten trazo libre y formas (rectángulo, contorno). */
export const SHAPE_TOOLS: readonly Tool[] = [...PAINT_TOOLS, 'ERASE'];

/** Forma de pintado: a mano alzada, rectángulo relleno o solo su contorno. */
export type PaintShape = 'FREE' | 'RECT' | 'OUTLINE';
export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Casillas de un rectángulo entre dos esquinas (en cualquier orden), relleno o solo el borde. */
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

/** Variantes ("pinceles") de las herramientas que colocan cosas de varios tipos. */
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
/** El mismo máximo que las reglas: el juego dibuja los mapas grandes por trozos. */
export const MAX_SIZE = MAX_MAP_SIZE;

export type SelectionKind = 'door' | 'lever' | 'plate' | 'chest' | 'item' | 'enemy';
export interface Selection {
  kind: SelectionKind;
  id: string;
}

export interface EditResult {
  changed: boolean;
  /** Objeto seleccionado tras la acción (undefined = sin cambios; null = ninguno). */
  select?: Selection | null;
  message?: string;
}

const CW: Record<Direction, Direction> = { N: 'E', E: 'S', S: 'W', W: 'N' };

type Lists = Required<Pick<DungeonMapData, 'torches' | 'levers' | 'plates' | 'doors' | 'traps' | 'enemies' | 'chests' | 'items'>>;

export function newMap(width = 12, height = 12, name = 'Nueva mazmorra'): DungeonMapData {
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

/** Caras de un muro que dan a suelo (donde puede ir una antorcha o palanca). */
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

/** ¿Hay algo "de suelo" que impida colocar otro objeto de suelo aquí? */
function floorOccupant(m: DungeonMapData, x: number, y: number): string | null {
  if (m.spawn.x === x && m.spawn.y === y) return 'la entrada';
  if (m.exit && m.exit.x === x && m.exit.y === y) return 'la salida';
  if ((m.plates ?? []).some(at(x, y))) return 'una placa';
  if ((m.doors ?? []).some(at(x, y))) return 'una puerta';
  if ((m.traps ?? []).some(at(x, y))) return 'una trampa';
  if ((m.chests ?? []).some(at(x, y))) return 'un cofre';
  if ((m.items ?? []).some(at(x, y))) return 'un objeto';
  return null;
}

/** Quita un disparador de todas las puertas que dependen de él. */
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

/** Objeto seleccionable en una casilla (las palancas, en su muro). */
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

/** ¿Sigue existiendo el objeto seleccionado? */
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

/** Borra el objeto seleccionado (y sus enlaces si es un disparador). */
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

/** Quita o recoloca lo que ya no encaja tras cambiar casillas o el tamaño. */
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
  if (ch !== '.' && m.spawn.x === x && m.spawn.y === y) return { changed: false, message: 'La entrada tiene que estar sobre suelo: muévela antes.' };
  const row = m.rows[y] as string;
  m.rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
  cleanup(m);
  return { changed: true };
}

/** Ciclo de una antorcha/palanca: nueva → siguiente cara válida → … → quitar. */
function cycleWallObject<T extends { x: number; y: number; face: Direction }>(
  m: DungeonMapData,
  list: T[],
  x: number,
  y: number,
  create: (face: Direction) => T,
  onRemove?: (o: T) => void,
): { changed: boolean; message?: string; object?: T } {
  if (!isWall(m, x, y)) return { changed: false, message: 'Va en un muro que dé a una casilla de suelo.' };
  const faces = validFaces(m, x, y);
  if (faces.length === 0) return { changed: false, message: 'Ese muro no da a ningún suelo.' };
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

/** Comprobación común para colocar un objeto de suelo nuevo. */
function canPlaceOnFloor(m: DungeonMapData, x: number, y: number, what: string): string | null {
  if (!isFloor(m, x, y)) return `${what} va sobre suelo.`;
  const occ = floorOccupant(m, x, y);
  return occ ? `Ahí ya hay ${occ}.` : null;
}

/**
 * Enlace de un disparador con una puerta. Cada clic avanza el ciclo:
 * sin enlace → debe estar activo → debe estar INACTIVO ("!id") → sin enlace.
 */
export function cycleLink(m: DungeonMapData, doorId: string, triggerId: string): EditResult {
  const l = ensureLists(m);
  const door = l.doors.find((d) => d.id === doorId);
  if (!door) return { changed: false, message: 'Primero elige una puerta.' };
  if (door.key) return { changed: false, message: 'Esta puerta tiene cerradura. Cámbiala a «Mecanismos» en el inspector para enlazarla.' };
  const conds = [...(door.lockedBy ?? [])];
  const i = conds.findIndex((c) => parseCondition(c).id === triggerId);
  let message: string;
  if (i < 0) {
    conds.push(triggerId);
    message = 'Enlazado: la puerta necesita este disparador ACTIVO.';
  } else if (!(conds[i] as string).startsWith('!')) {
    conds[i] = `!${triggerId}`;
    message = 'Invertido: la puerta necesita este disparador INACTIVO (p. ej. se cierra al pisar la placa).';
  } else {
    conds.splice(i, 1);
    message = 'Enlace quitado.';
  }
  if (conds.length > 0) door.lockedBy = conds;
  else {
    delete door.lockedBy;
    delete door.logic;
  }
  delete door.isOpen;
  // targetId es informativo: apunta a la última puerta enlazada.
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
      if (!isFloor(m, x, y)) return { changed: false, message: 'La entrada va sobre suelo.' };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Ahí ya hay ${occ}.` };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'Ahí hay un enemigo.' };
      m.spawn = { x, y, facing: m.spawn.facing };
      return { changed: true };
    }
    case 'EXIT': {
      if (!isFloor(m, x, y)) return { changed: false, message: 'La salida va sobre suelo.' };
      if (m.exit && m.exit.x === x && m.exit.y === y) return { changed: false };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Ahí ya hay ${occ}.` };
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
      const bad = canPlaceOnFloor(m, x, y, 'Una placa');
      if (bad) return { changed: false, message: bad };
      const id = nextId(m, 'plate');
      l.plates.push({ id, x, y, targetId: '', mode: 'HOLD' });
      return { changed: true, select: { kind: 'plate', id } };
    }
    case 'DOOR': {
      const d = l.doors.find(at(x, y));
      if (d) return { changed: false, select: { kind: 'door', id: d.id } };
      const bad = canPlaceOnFloor(m, x, y, 'Una puerta');
      if (bad) return { changed: false, message: `${bad} Mejor en un hueco entre muros.` };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'Ahí hay un enemigo.' };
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
      const bad = canPlaceOnFloor(m, x, y, 'Una trampa');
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
      if (!isFloor(m, x, y)) return { changed: false, message: 'Los enemigos van sobre suelo.' };
      if (m.spawn.x === x && m.spawn.y === y) return { changed: false, message: 'No en la entrada.' };
      if (l.doors.some(at(x, y))) return { changed: false, message: 'No en una puerta.' };
      if (l.chests.some(at(x, y))) return { changed: false, message: 'No encima de un cofre.' };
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
      const bad = canPlaceOnFloor(m, x, y, 'Un cofre');
      if (bad) return { changed: false, message: bad };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'Ahí hay un enemigo.' };
      const id = nextId(m, 'chest');
      l.chests.push({ id, x, y, facing: 'S', gold: 50 });
      return { changed: true, select: { kind: 'chest', id } };
    }
    case 'ITEM': {
      const it = l.items.find(at(x, y));
      if (it) return { changed: false, select: { kind: 'item', id: it.id } };
      const bad = canPlaceOnFloor(m, x, y, 'Un objeto');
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
      if (!trigger) return { changed: false, message: 'Elige una puerta y luego las palancas o placas que la controlan.' };
      if (selected?.kind !== 'door') return { changed: false, message: 'Primero elige una puerta.' };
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

/** Cambia el tamaño conservando la esquina superior izquierda; lo nuevo es muro. */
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
