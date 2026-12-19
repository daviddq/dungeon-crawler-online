// "Playability" checks for a map (beyond the shape validated by
// validateDungeonData). Used by the live editor and by the server on save.
import type { DungeonMapData, KeyColor } from './types.js';
import { ENEMY_TYPES, ITEM_TYPES, KEY_COLORS } from './types.js';
import { step } from './direction.js';
import { MAX_GOLD, MAX_TIMER_S, MIN_TIMER_S, parseCondition } from './map.js';
import { KEY_COLOR_DEFS, keyName } from './loot.js';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface DungeonIssue {
  level: 'error' | 'warning';
  message: string;
  x?: number;
  y?: number;
}

export const MAX_TITLE_LENGTH = 48;
/**
 * Limit of objects per list (prevents abusive maps). It also bounds the size
 * of the map JSON (256 KB HTTP body) and of each STATE, which carries every entity.
 */
export const MAX_OBJECTS_PER_KIND = 128;

/**
 * Reviews a map whose shape is already validated. An `error` prevents saving or
 * playing; a `warning` is a notice for the author.
 */
export function lintDungeon(d: DungeonMapData): DungeonIssue[] {
  const issues: DungeonIssue[] = [];
  const err = (message: string, x?: number, y?: number) => issues.push({ level: 'error', message, ...(x !== undefined && y !== undefined ? { x, y } : {}) });
  const warn = (message: string, x?: number, y?: number) => issues.push({ level: 'warning', message, ...(x !== undefined && y !== undefined ? { x, y } : {}) });

  const tileAt = (x: number, y: number): string => d.rows[y]?.[x] ?? '#';
  const isFloor = (x: number, y: number) => tileAt(x, y) === '.';
  const isWallTile = (x: number, y: number) => tileAt(x, y) === '#';

  if (typeof d.name !== 'string' || d.name.trim().length < 3 || d.name.length > MAX_TITLE_LENGTH) {
    err(`The name must be between 3 and ${MAX_TITLE_LENGTH} characters long.`);
  }

  for (const key of ['torches', 'levers', 'plates', 'doors', 'traps', 'enemies', 'chests', 'items'] as const) {
    if ((d[key]?.length ?? 0) > MAX_OBJECTS_PER_KIND) err(`Too many objects in ${key} (max ${MAX_OBJECTS_PER_KIND}).`);
  }

  // --- Unique ids -----------------------------------------------------------
  const ids = new Map<string, string>();
  const claimId = (id: unknown, what: string, x: number, y: number) => {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
      err(`${what} with an invalid id.`, x, y);
      return;
    }
    const prev = ids.get(id);
    if (prev) err(`Duplicate id "${id}" (${prev.toLowerCase()} and ${what.toLowerCase()}).`, x, y);
    else ids.set(id, what);
  };
  for (const l of d.levers ?? []) claimId(l.id, 'Lever', l.x, l.y);
  for (const p of d.plates ?? []) claimId(p.id, 'Plate', p.x, p.y);
  for (const dd of d.doors ?? []) claimId(dd.id, 'Door', dd.x, dd.y);
  for (const e of d.enemies ?? []) claimId(e.id, 'Enemy', e.x, e.y);
  for (const c of d.chests ?? []) claimId(c.id, 'Chest', c.x, c.y);
  for (const it of d.items ?? []) claimId(it.id, 'Item', it.x, it.y);

  // --- Positions -------------------------------------------------------------
  const { spawn, exit } = d;
  if (!isFloor(spawn.x, spawn.y)) err('The entrance must be on a floor tile.', spawn.x, spawn.y);
  if (!exit) err('The exit is missing.');
  else if (!isFloor(exit.x, exit.y)) err('The exit must be on a floor tile.', exit.x, exit.y);

  const onWall = (list: { x: number; y: number; face: string }[] | undefined, what: string) => {
    for (const o of list ?? []) {
      if (!isWallTile(o.x, o.y)) {
        err(`${what} must be on a wall.`, o.x, o.y);
        continue;
      }
      const f = step(o.x, o.y, o.face as Parameters<typeof step>[2]);
      if (!isFloor(f.x, f.y)) err(`${what} must face a floor tile.`, o.x, o.y);
    }
  };
  onWall(d.torches, 'Torch');
  onWall(d.levers, 'Lever');

  // Only one "floor" object per tile (the entrance counts).
  const floorUse = new Map<string, string>();
  const useFloor = (x: number, y: number, what: string) => {
    if (!isFloor(x, y)) {
      err(`${what} must be on a floor tile.`, x, y);
      return;
    }
    const k = `${x},${y}`;
    const prev = floorUse.get(k);
    if (prev) err(`${what} and ${prev.toLowerCase()} share a tile.`, x, y);
    else floorUse.set(k, what);
  };
  useFloor(spawn.x, spawn.y, 'The entrance');
  if (exit) useFloor(exit.x, exit.y, 'The exit');
  for (const p of d.plates ?? []) useFloor(p.x, p.y, 'A plate');
  for (const dd of d.doors ?? []) useFloor(dd.x, dd.y, 'A door');
  for (const t of d.traps ?? []) useFloor(t.x, t.y, 'A trap');
  for (const c of d.chests ?? []) useFloor(c.x, c.y, 'A chest');
  for (const it of d.items ?? []) useFloor(it.x, it.y, 'An item');
  const chestAt = (x: number, y: number) => (d.chests ?? []).some((c) => c.x === x && c.y === y);
  const enemyTiles = new Set<string>();
  for (const e of d.enemies ?? []) {
    if (!isFloor(e.x, e.y)) err('An enemy must be on a floor tile.', e.x, e.y);
    const k = `${e.x},${e.y}`;
    if (enemyTiles.has(k)) err('Two enemies on the same tile.', e.x, e.y);
    enemyTiles.add(k);
    if (e.x === spawn.x && e.y === spawn.y) err('An enemy cannot be on the entrance.', e.x, e.y);
    const doorHere = (d.doors ?? []).some((dd) => dd.x === e.x && dd.y === e.y);
    if (doorHere) err('An enemy cannot be on a door.', e.x, e.y);
    if (chestAt(e.x, e.y)) err('An enemy cannot be on a chest.', e.x, e.y);
  }

  // --- Links -----------------------------------------------------------------
  const triggerIds = new Set([...(d.levers ?? []).map((l) => l.id), ...(d.plates ?? []).map((p) => p.id)]);
  const usedTriggers = new Set<string>();
  for (const dd of d.doors ?? []) {
    const conds = dd.lockedBy ?? [];
    if (dd.key && conds.length > 0) err(`Door "${dd.id}" has both a lock and mechanisms: pick one.`, dd.x, dd.y);
    if (dd.kind === 'WALL' && dd.key) err(`Moving wall "${dd.id}" cannot have a lock.`, dd.x, dd.y);
    if (dd.kind === 'WALL' && conds.length === 0) warn(`Moving wall "${dd.id}" does not depend on any plate or lever: it will never move.`, dd.x, dd.y);
    const seenIds = new Set<string>();
    for (const c of conds) {
      const { id } = parseCondition(c);
      if (!triggerIds.has(id)) err(`Door "${dd.id}" depends on "${id}", which does not exist.`, dd.x, dd.y);
      if (seenIds.has(id)) err(`Door "${dd.id}" repeats the condition "${id}".`, dd.x, dd.y);
      seenIds.add(id);
      usedTriggers.add(id);
    }
  }
  for (const l of d.levers ?? []) if (!usedTriggers.has(l.id)) warn('Lever with no linked door.', l.x, l.y);
  for (const p of d.plates ?? []) if (!usedTriggers.has(p.id)) warn('Plate with no linked door.', p.x, p.y);
  const timerBad = (t: number | undefined) => t !== undefined && !(t >= MIN_TIMER_S && t <= MAX_TIMER_S);
  for (const l of d.levers ?? []) if (timerBad(l.timer)) err(`Timer out of range (${MIN_TIMER_S}-${MAX_TIMER_S} s).`, l.x, l.y);
  for (const p of d.plates ?? []) {
    if (timerBad(p.timer)) err(`Timer out of range (${MIN_TIMER_S}-${MAX_TIMER_S} s).`, p.x, p.y);
    if (p.timer && p.mode === 'LATCH') warn('A LATCH plate does not use a timer.', p.x, p.y);
    if (p.by === 'ENEMIES' && (d.enemies ?? []).length === 0) warn('Plate for enemies only, but the map has none.', p.x, p.y);
  }

  // --- Enemies, chests and items ----------------------------------------------
  for (const e of d.enemies ?? []) if (!ENEMY_TYPES.includes(e.type)) err('Unknown enemy type.', e.x, e.y);
  for (const it of d.items ?? []) {
    if (!ITEM_TYPES.includes(it.type)) err('Unknown item type.', it.x, it.y);
    if (it.type === 'KEY' && (!it.key || !KEY_COLORS.includes(it.key))) err('Key without a color.', it.x, it.y);
    if (it.amount !== undefined && !(it.amount >= 0 && it.amount <= MAX_GOLD)) err(`Gold amount out of range (0-${MAX_GOLD}).`, it.x, it.y);
  }
  for (const c of d.chests ?? []) {
    if (c.gold !== undefined && !(c.gold >= 0 && c.gold <= MAX_GOLD)) err(`Gold amount out of range (0-${MAX_GOLD}).`, c.x, c.y);
    if (!c.gold && !c.key && !c.potion) warn('Empty chest.', c.x, c.y);
  }

  // --- Keys and locks --------------------------------------------------------
  const keySources = (color: KeyColor) =>
    (d.items ?? []).filter((it) => it.type === 'KEY' && it.key === color).length + (d.chests ?? []).filter((c) => c.key === color).length;
  for (const color of KEY_COLORS) {
    const locks = (d.doors ?? []).filter((dd) => dd.key === color);
    const keys = keySources(color);
    if (locks.length > keys) {
      const first = locks[0];
      warn(`${capitalize(KEY_COLOR_DEFS[color].gem)} locks: ${locks.length}, but there ${keys === 1 ? 'is' : 'are'} only ${keys} ${keyName(color)}${keys === 1 ? '' : 's'}.`, first?.x, first?.y);
    }
    if (keys > 0 && locks.length === 0) warn(`There is a ${keyName(color)} but no lock of that color.`);
  }

  // --- Reachability (linked doors count as openable; the real validation
  // is that the author clears the dungeon) ----------------------------------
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
    if (!seen.has(k(exit.x, exit.y))) err('The exit is not reachable from the entrance.', exit.x, exit.y);
    for (const l of d.levers ?? []) {
      const f = step(l.x, l.y, l.face);
      if (isFloor(f.x, f.y) && !seen.has(k(f.x, f.y))) warn('This lever cannot be reached.', l.x, l.y);
    }
    for (const p of d.plates ?? []) if (!seen.has(k(p.x, p.y))) warn('This plate cannot be reached.', p.x, p.y);
    for (const it of d.items ?? []) if (!seen.has(k(it.x, it.y))) warn('This item cannot be reached.', it.x, it.y);
    for (const c of d.chests ?? []) if (!adjacentSeen(seen, c.x, c.y)) warn('This chest cannot be reached.', c.x, c.y);

    // Keys: greedily open locks with the keys that can be reached. If the
    // exit is still unreachable, warn (some other order might work, so it is
    // not an error).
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
          warn('There may not be enough keys to reach the exit.', exit.x, exit.y);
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
 * Clean copy of a map whose shape is already validated: only the known fields
 * (drops any extra data coming from a client).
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
