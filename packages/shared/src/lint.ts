// Comprobaciones de "jugabilidad" de un mapa (más allá de la forma que valida
// validateDungeonData). Las usa el editor en vivo y el servidor al guardar.
import type { DungeonMapData, KeyColor } from './types.js';
import { ENEMY_TYPES, ITEM_TYPES, KEY_COLORS } from './types.js';
import { step } from './direction.js';
import { MAX_GOLD, MAX_TIMER_S, MIN_TIMER_S, parseCondition } from './map.js';
import { KEY_COLOR_DEFS, keyName } from './loot.js';

export interface DungeonIssue {
  level: 'error' | 'warning';
  message: string;
  x?: number;
  y?: number;
}

export const MAX_TITLE_LENGTH = 48;
/**
 * Límite de objetos por lista (evita mapas abusivos). Acota también el tamaño
 * del mapa en JSON (cuerpo HTTP de 256 KB) y de cada STATE, que lleva todas las entidades.
 */
export const MAX_OBJECTS_PER_KIND = 128;

/**
 * Revisa un mapa ya validado en forma. Los `error` impiden guardar/jugar;
 * los `warning` son avisos para el autor.
 */
export function lintDungeon(d: DungeonMapData): DungeonIssue[] {
  const issues: DungeonIssue[] = [];
  const err = (message: string, x?: number, y?: number) => issues.push({ level: 'error', message, ...(x !== undefined && y !== undefined ? { x, y } : {}) });
  const warn = (message: string, x?: number, y?: number) => issues.push({ level: 'warning', message, ...(x !== undefined && y !== undefined ? { x, y } : {}) });

  const tileAt = (x: number, y: number): string => d.rows[y]?.[x] ?? '#';
  const isFloor = (x: number, y: number) => tileAt(x, y) === '.';
  const isWallTile = (x: number, y: number) => tileAt(x, y) === '#';

  if (typeof d.name !== 'string' || d.name.trim().length < 3 || d.name.length > MAX_TITLE_LENGTH) {
    err(`El nombre debe tener entre 3 y ${MAX_TITLE_LENGTH} caracteres.`);
  }

  for (const key of ['torches', 'levers', 'plates', 'doors', 'traps', 'enemies', 'chests', 'items'] as const) {
    if ((d[key]?.length ?? 0) > MAX_OBJECTS_PER_KIND) err(`Demasiados objetos en ${key} (máx. ${MAX_OBJECTS_PER_KIND}).`);
  }

  // --- Ids únicos -----------------------------------------------------------
  const ids = new Map<string, string>();
  const claimId = (id: unknown, what: string, x: number, y: number) => {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
      err(`${what} con id inválido.`, x, y);
      return;
    }
    const prev = ids.get(id);
    if (prev) err(`Id repetido "${id}" (${prev} y ${what}).`, x, y);
    else ids.set(id, what);
  };
  for (const l of d.levers ?? []) claimId(l.id, 'palanca', l.x, l.y);
  for (const p of d.plates ?? []) claimId(p.id, 'placa', p.x, p.y);
  for (const dd of d.doors ?? []) claimId(dd.id, 'puerta', dd.x, dd.y);
  for (const e of d.enemies ?? []) claimId(e.id, 'enemigo', e.x, e.y);
  for (const c of d.chests ?? []) claimId(c.id, 'cofre', c.x, c.y);
  for (const it of d.items ?? []) claimId(it.id, 'objeto', it.x, it.y);

  // --- Posiciones -------------------------------------------------------------
  const { spawn, exit } = d;
  if (!isFloor(spawn.x, spawn.y)) err('La entrada debe estar sobre suelo.', spawn.x, spawn.y);
  if (!exit) err('Falta la salida.');
  else if (!isFloor(exit.x, exit.y)) err('La salida debe estar sobre suelo.', exit.x, exit.y);

  const onWall = (list: { x: number; y: number; face: string }[] | undefined, what: string) => {
    for (const o of list ?? []) {
      if (!isWallTile(o.x, o.y)) {
        err(`${what} debe ir en un muro.`, o.x, o.y);
        continue;
      }
      const f = step(o.x, o.y, o.face as Parameters<typeof step>[2]);
      if (!isFloor(f.x, f.y)) err(`${what} debe mirar hacia una casilla de suelo.`, o.x, o.y);
    }
  };
  onWall(d.torches, 'Antorcha');
  onWall(d.levers, 'Palanca');

  // Un solo objeto "de suelo" por casilla (la entrada cuenta).
  const floorUse = new Map<string, string>();
  const useFloor = (x: number, y: number, what: string) => {
    if (!isFloor(x, y)) {
      err(`${what} debe ir sobre suelo.`, x, y);
      return;
    }
    const k = `${x},${y}`;
    const prev = floorUse.get(k);
    if (prev) err(`${what} y ${prev} comparten casilla.`, x, y);
    else floorUse.set(k, what);
  };
  useFloor(spawn.x, spawn.y, 'la entrada');
  if (exit) useFloor(exit.x, exit.y, 'la salida');
  for (const p of d.plates ?? []) useFloor(p.x, p.y, 'una placa');
  for (const dd of d.doors ?? []) useFloor(dd.x, dd.y, 'una puerta');
  for (const t of d.traps ?? []) useFloor(t.x, t.y, 'una trampa');
  for (const c of d.chests ?? []) useFloor(c.x, c.y, 'un cofre');
  for (const it of d.items ?? []) useFloor(it.x, it.y, 'un objeto');
  const chestAt = (x: number, y: number) => (d.chests ?? []).some((c) => c.x === x && c.y === y);
  const enemyTiles = new Set<string>();
  for (const e of d.enemies ?? []) {
    if (!isFloor(e.x, e.y)) err('Un enemigo debe ir sobre suelo.', e.x, e.y);
    const k = `${e.x},${e.y}`;
    if (enemyTiles.has(k)) err('Dos enemigos en la misma casilla.', e.x, e.y);
    enemyTiles.add(k);
    if (e.x === spawn.x && e.y === spawn.y) err('Un enemigo no puede estar en la entrada.', e.x, e.y);
    const doorHere = (d.doors ?? []).some((dd) => dd.x === e.x && dd.y === e.y);
    if (doorHere) err('Un enemigo no puede estar en una puerta.', e.x, e.y);
    if (chestAt(e.x, e.y)) err('Un enemigo no puede estar sobre un cofre.', e.x, e.y);
  }

  // --- Enlaces -----------------------------------------------------------------
  const triggerIds = new Set([...(d.levers ?? []).map((l) => l.id), ...(d.plates ?? []).map((p) => p.id)]);
  const usedTriggers = new Set<string>();
  for (const dd of d.doors ?? []) {
    const conds = dd.lockedBy ?? [];
    if (dd.key && conds.length > 0) err(`La puerta "${dd.id}" tiene cerradura y mecanismos a la vez: elige uno.`, dd.x, dd.y);
    if (dd.kind === 'WALL' && dd.key) err(`El muro móvil "${dd.id}" no puede tener cerradura.`, dd.x, dd.y);
    if (dd.kind === 'WALL' && conds.length === 0) warn(`El muro móvil "${dd.id}" no depende de ninguna placa ni palanca: nunca se moverá.`, dd.x, dd.y);
    const seenIds = new Set<string>();
    for (const c of conds) {
      const { id } = parseCondition(c);
      if (!triggerIds.has(id)) err(`La puerta "${dd.id}" depende de "${id}", que no existe.`, dd.x, dd.y);
      if (seenIds.has(id)) err(`La puerta "${dd.id}" repite la condición "${id}".`, dd.x, dd.y);
      seenIds.add(id);
      usedTriggers.add(id);
    }
  }
  for (const l of d.levers ?? []) if (!usedTriggers.has(l.id)) warn('Palanca sin puerta enlazada.', l.x, l.y);
  for (const p of d.plates ?? []) if (!usedTriggers.has(p.id)) warn('Placa sin puerta enlazada.', p.x, p.y);
  const timerBad = (t: number | undefined) => t !== undefined && !(t >= MIN_TIMER_S && t <= MAX_TIMER_S);
  for (const l of d.levers ?? []) if (timerBad(l.timer)) err(`Temporizador fuera de rango (${MIN_TIMER_S}-${MAX_TIMER_S} s).`, l.x, l.y);
  for (const p of d.plates ?? []) {
    if (timerBad(p.timer)) err(`Temporizador fuera de rango (${MIN_TIMER_S}-${MAX_TIMER_S} s).`, p.x, p.y);
    if (p.timer && p.mode === 'LATCH') warn('Una placa LATCH no usa temporizador.', p.x, p.y);
    if (p.by === 'ENEMIES' && (d.enemies ?? []).length === 0) warn('Placa solo para enemigos, pero el mapa no tiene ninguno.', p.x, p.y);
  }

  // --- Enemigos, cofres y objetos ----------------------------------------------
  for (const e of d.enemies ?? []) if (!ENEMY_TYPES.includes(e.type)) err('Tipo de enemigo desconocido.', e.x, e.y);
  for (const it of d.items ?? []) {
    if (!ITEM_TYPES.includes(it.type)) err('Tipo de objeto desconocido.', it.x, it.y);
    if (it.type === 'KEY' && (!it.key || !KEY_COLORS.includes(it.key))) err('Llave sin color.', it.x, it.y);
    if (it.amount !== undefined && !(it.amount >= 0 && it.amount <= MAX_GOLD)) err(`Cantidad de oro fuera de rango (0-${MAX_GOLD}).`, it.x, it.y);
  }
  for (const c of d.chests ?? []) {
    if (c.gold !== undefined && !(c.gold >= 0 && c.gold <= MAX_GOLD)) err(`Cantidad de oro fuera de rango (0-${MAX_GOLD}).`, c.x, c.y);
    if (!c.gold && !c.key && !c.potion) warn('Cofre vacío.', c.x, c.y);
  }

  // --- Llaves y cerraduras --------------------------------------------------------
  const keySources = (color: KeyColor) =>
    (d.items ?? []).filter((it) => it.type === 'KEY' && it.key === color).length + (d.chests ?? []).filter((c) => c.key === color).length;
  for (const color of KEY_COLORS) {
    const locks = (d.doors ?? []).filter((dd) => dd.key === color);
    const keys = keySources(color);
    if (locks.length > keys) {
      const first = locks[0];
      warn(`Cerraduras de ${KEY_COLOR_DEFS[color].gem}: ${locks.length}, pero solo hay ${keys} ${keyName(color)}${keys === 1 ? '' : 's'}.`, first?.x, first?.y);
    }
    if (keys > 0 && locks.length === 0) warn(`Hay ${keyName(color)} pero ninguna cerradura de ese color.`);
  }

  // --- Alcanzabilidad (las puertas enlazadas cuentan como abribles; la
  // validación real es que el autor la supere) ----------------------------------
  if (exit && isFloor(spawn.x, spawn.y) && isFloor(exit.x, exit.y)) {
    const k = (x: number, y: number) => `${x},${y}`;
    const passable = (x: number, y: number) => isFloor(x, y) && !chestAt(x, y);
    const flood = (blocked: (x: number, y: number) => boolean): Set<string> => {
      const seen = new Set<string>([k(spawn.x, spawn.y)]);
      const queue = [{ x: spawn.x, y: spawn.y }];
      while (queue.length > 0) {
        const c = queue.shift() as { x: number; y: number };
        for (const dir of ['N', 'E', 'S', 'W'] as const) {
          const n = step(c.x, c.y, dir);
          if (seen.has(k(n.x, n.y)) || !passable(n.x, n.y) || blocked(n.x, n.y)) continue;
          seen.add(k(n.x, n.y));
          queue.push(n);
        }
      }
      return seen;
    };
    const seen = flood(() => false);
    const adjacentSeen = (set: Set<string>, x: number, y: number) =>
      (['N', 'E', 'S', 'W'] as const).some((dir) => {
        const n = step(x, y, dir);
        return set.has(k(n.x, n.y));
      });
    if (!seen.has(k(exit.x, exit.y))) err('La salida no es alcanzable desde la entrada.', exit.x, exit.y);
    for (const l of d.levers ?? []) {
      const f = step(l.x, l.y, l.face);
      if (isFloor(f.x, f.y) && !seen.has(k(f.x, f.y))) warn('No se puede llegar a esta palanca.', l.x, l.y);
    }
    for (const p of d.plates ?? []) if (!seen.has(k(p.x, p.y))) warn('No se puede llegar a esta placa.', p.x, p.y);
    for (const it of d.items ?? []) if (!seen.has(k(it.x, it.y))) warn('No se puede llegar a este objeto.', it.x, it.y);
    for (const c of d.chests ?? []) if (!adjacentSeen(seen, c.x, c.y)) warn('No se puede llegar a este cofre.', c.x, c.y);

    // Llaves: abre cerraduras con las llaves que se pueden alcanzar, de forma
    // voraz. Si aun así no se llega a la salida, avisa (puede haber un orden
    // que sí funcione, por eso no es un error).
    const locks = (d.doors ?? []).filter((dd) => dd.key);
    if (locks.length > 0) {
      const opened = new Set<string>();
      const lockedAt = new Map(locks.map((dd) => [k(dd.x, dd.y), dd]));
      for (;;) {
        const area = flood((x, y) => {
          const dd = lockedAt.get(k(x, y));
          return !!dd && !opened.has(dd.id);
        });
        if (area.has(k(exit.x, exit.y))) break;
        const have: Partial<Record<KeyColor, number>> = {};
        for (const it of d.items ?? []) if (it.type === 'KEY' && it.key && area.has(k(it.x, it.y))) have[it.key] = (have[it.key] ?? 0) + 1;
        for (const c of d.chests ?? []) if (c.key && adjacentSeen(area, c.x, c.y)) have[c.key] = (have[c.key] ?? 0) + 1;
        for (const dd of locks) if (opened.has(dd.id) && dd.key) have[dd.key] = (have[dd.key] ?? 0) - 1;
        const next = locks.find((dd) => dd.key && !opened.has(dd.id) && adjacentSeen(area, dd.x, dd.y) && (have[dd.key] ?? 0) > 0);
        if (!next) {
          warn('Puede que no haya llaves suficientes para llegar a la salida.', exit.x, exit.y);
          break;
        }
        opened.add(next.id);
      }
    }
  }
  return issues;
}

export function hasErrors(issues: DungeonIssue[]): boolean {
  return issues.some((i) => i.level === 'error');
}

/**
 * Copia limpia de un mapa ya validado en forma: solo los campos conocidos
 * (descarta cualquier dato extra que venga de un cliente).
 */
export function normalizeDungeonData(d: DungeonMapData): DungeonMapData {
  const xy = (o: { x: number; y: number }) => ({ x: o.x, y: o.y });
  return {
    version: 1,
    name: String(d.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_TITLE_LENGTH),
    width: d.width,
    height: d.height,
    rows: [...d.rows],
    spawn: { ...xy(d.spawn), facing: d.spawn.facing },
    torches: (d.torches ?? []).map((t) => ({ ...xy(t), face: t.face })),
    levers: (d.levers ?? []).map((l) => ({
      id: l.id,
      ...xy(l),
      face: l.face,
      targetId: String(l.targetId ?? ''),
      ...(l.timer ? { timer: l.timer } : {}),
    })),
    plates: (d.plates ?? []).map((p) => ({
      id: p.id,
      ...xy(p),
      targetId: String(p.targetId ?? ''),
      mode: p.mode === 'LATCH' ? 'LATCH' : 'HOLD',
      ...(p.by === 'PLAYERS' || p.by === 'ENEMIES' ? { by: p.by } : {}),
      ...(p.timer && p.mode !== 'LATCH' ? { timer: p.timer } : {}),
    })),
    doors: (d.doors ?? []).map((dd) => {
      const linked = !dd.key && dd.lockedBy && dd.lockedBy.length > 0;
      return {
        id: dd.id,
        ...xy(dd),
        kind: dd.kind === 'PORTCULLIS' || dd.kind === 'WALL' ? dd.kind : 'DOOR',
        ...(linked ? { lockedBy: (dd.lockedBy ?? []).map(String) } : {}),
        ...(linked && dd.logic === 'ANY' ? { logic: 'ANY' as const } : {}),
        ...(dd.key ? { key: dd.key } : {}),
        ...(dd.kind === 'WALL' && dd.slide ? { slide: dd.slide } : {}),
        ...(!linked && !dd.key && dd.kind !== 'WALL' && dd.isOpen ? { isOpen: true } : {}),
      };
    }),
    traps: (d.traps ?? []).map((t) => ({ ...xy(t), type: 'SPIKES' as const })),
    ...(d.exit ? { exit: xy(d.exit) } : {}),
    enemies: (d.enemies ?? []).map((e) => ({ id: e.id, type: e.type, ...xy(e), facing: e.facing })),
    chests: (d.chests ?? []).map((c) => ({
      id: c.id,
      ...xy(c),
      facing: c.facing,
      gold: Math.max(0, Math.min(MAX_GOLD, Math.round(c.gold ?? 0))),
      ...(c.key ? { key: c.key } : {}),
      ...(c.potion ? { potion: true } : {}),
    })),
    items: (d.items ?? []).map((it) => ({
      id: it.id,
      ...xy(it),
      type: it.type,
      ...(it.type === 'GOLD' ? { amount: Math.max(0, Math.min(MAX_GOLD, Math.round(it.amount ?? 25))) } : {}),
      ...(it.type === 'KEY' && it.key ? { key: it.key } : {}),
    })),
  };
}
