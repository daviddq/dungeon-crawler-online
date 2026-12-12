// Operaciones de edición sobre un DungeonMapData (mutan el mapa recibido).
// Sin DOM: la interfaz vive en main.ts y el dibujo en draw.ts.
import { DIRECTIONS, step, type Direction, type DungeonMapData } from '@dungeon/shared';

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
  | 'SKELETON'
  | 'LINK'
  | 'ERASE';

/** Herramientas que pintan casillas (admiten arrastrar). */
export const PAINT_TOOLS: readonly Tool[] = ['WALL', 'FLOOR', 'PIT'];

export const MIN_SIZE = 5;
export const MAX_SIZE = 40;

export interface EditResult {
  changed: boolean;
  /** Puerta seleccionada para enlazar, si la acción la elige. */
  selectDoor?: string | null;
  message?: string;
}

const CW: Record<Direction, Direction> = { N: 'E', E: 'S', S: 'W', W: 'N' };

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

function ensureLists(m: DungeonMapData): Required<Pick<DungeonMapData, 'torches' | 'levers' | 'plates' | 'doors' | 'traps' | 'enemies'>> {
  m.torches ??= [];
  m.levers ??= [];
  m.plates ??= [];
  m.doors ??= [];
  m.traps ??= [];
  m.enemies ??= [];
  return m as Required<DungeonMapData>;
}

export function nextId(m: DungeonMapData, prefix: string): string {
  const used = new Set([...(m.levers ?? []), ...(m.plates ?? []), ...(m.doors ?? []), ...(m.enemies ?? [])].map((o) => o.id));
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
  return null;
}

function removeTrigger(m: DungeonMapData, id: string): void {
  for (const d of m.doors ?? []) {
    if (d.lockedBy) {
      d.lockedBy = d.lockedBy.filter((t) => t !== id);
      if (d.lockedBy.length === 0) delete d.lockedBy;
    }
  }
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
): EditResult {
  if (!isWall(m, x, y)) return { changed: false, message: 'Va en un muro que dé a una casilla de suelo.' };
  const faces = validFaces(m, x, y);
  if (faces.length === 0) return { changed: false, message: 'Ese muro no da a ningún suelo.' };
  const existing = list.find(at(x, y));
  if (!existing) {
    list.push(create(faces[0] as Direction));
    return { changed: true };
  }
  const i = faces.indexOf(existing.face);
  if (i >= 0 && i < faces.length - 1) {
    existing.face = faces[i + 1] as Direction;
  } else {
    list.splice(list.indexOf(existing), 1);
    onRemove?.(existing);
  }
  return { changed: true };
}

export function applyTool(m: DungeonMapData, tool: Tool, x: number, y: number, selectedDoor: string | null): EditResult {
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
    case 'TORCH':
      return cycleWallObject(m, l.torches, x, y, (face) => ({ x, y, face }));
    case 'LEVER':
      return cycleWallObject(
        m,
        l.levers,
        x,
        y,
        (face) => ({ id: nextId(m, 'lever'), x, y, face, targetId: '' }),
        (lv) => removeTrigger(m, lv.id),
      );
    case 'PLATE': {
      const p = l.plates.find(at(x, y));
      if (p) {
        p.mode = p.mode === 'LATCH' ? 'HOLD' : 'LATCH';
        return { changed: true };
      }
      if (!isFloor(m, x, y)) return { changed: false, message: 'Las placas van sobre suelo.' };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Ahí ya hay ${occ}.` };
      l.plates.push({ id: nextId(m, 'plate'), x, y, targetId: '', mode: 'HOLD' });
      return { changed: true };
    }
    case 'DOOR': {
      const d = l.doors.find(at(x, y));
      if (d) {
        d.kind = d.kind === 'PORTCULLIS' ? 'DOOR' : 'PORTCULLIS';
        return { changed: true, selectDoor: d.id };
      }
      if (!isFloor(m, x, y)) return { changed: false, message: 'Las puertas van sobre suelo, en un hueco entre muros.' };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Ahí ya hay ${occ}.` };
      if (l.enemies.some(at(x, y))) return { changed: false, message: 'Ahí hay un enemigo.' };
      const id = nextId(m, 'door');
      l.doors.push({ id, x, y, kind: 'DOOR' });
      return { changed: true, selectDoor: id };
    }
    case 'SPIKES': {
      const t = l.traps.find(at(x, y));
      if (t) {
        l.traps.splice(l.traps.indexOf(t), 1);
        return { changed: true };
      }
      if (!isFloor(m, x, y)) return { changed: false, message: 'Los pinchos van sobre suelo.' };
      const occ = floorOccupant(m, x, y);
      if (occ) return { changed: false, message: `Ahí ya hay ${occ}.` };
      l.traps.push({ x, y, type: 'SPIKES' });
      return { changed: true };
    }
    case 'SKELETON': {
      const e = l.enemies.find(at(x, y));
      if (e) {
        e.facing = CW[e.facing];
        return { changed: true };
      }
      if (!isFloor(m, x, y)) return { changed: false, message: 'Los enemigos van sobre suelo.' };
      if (m.spawn.x === x && m.spawn.y === y) return { changed: false, message: 'No en la entrada.' };
      if (l.doors.some(at(x, y))) return { changed: false, message: 'No en una puerta.' };
      l.enemies.push({ id: nextId(m, 'skeleton'), type: 'SKELETON', x, y, facing: 'S' });
      return { changed: true };
    }
    case 'LINK': {
      const door = l.doors.find(at(x, y));
      if (door) return { changed: false, selectDoor: door.id === selectedDoor ? null : door.id };
      const trigger = l.levers.find(at(x, y)) ?? l.plates.find(at(x, y));
      if (!trigger) return { changed: false, message: 'Elige una puerta y luego las palancas o placas que la abren.' };
      const target = l.doors.find((d) => d.id === selectedDoor);
      if (!target) return { changed: false, message: 'Primero elige una puerta.' };
      const set = new Set(target.lockedBy ?? []);
      if (set.has(trigger.id)) set.delete(trigger.id);
      else set.add(trigger.id);
      if (set.size > 0) target.lockedBy = [...set];
      else delete target.lockedBy;
      // targetId es informativo: apunta a la última puerta enlazada.
      trigger.targetId = set.has(trigger.id) ? target.id : '';
      return { changed: true };
    }
    case 'ERASE': {
      for (const list of [l.torches, l.traps] as { x: number; y: number }[][]) {
        const i = list.findIndex(at(x, y));
        if (i >= 0) {
          list.splice(i, 1);
          return { changed: true };
        }
      }
      for (const list of [l.levers, l.plates, l.doors, l.enemies] as { id: string; x: number; y: number }[][]) {
        const i = list.findIndex(at(x, y));
        if (i >= 0) {
          const [o] = list.splice(i, 1);
          if (o) removeTrigger(m, o.id);
          return { changed: true, ...(list === l.doors && o?.id === selectedDoor ? { selectDoor: null } : {}) };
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
