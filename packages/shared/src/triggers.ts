// Dungeon event system: levers and pressure plates activate triggers; linked
// doors open when their conditions are met (all or any; "!id" = inactive
// trigger).
import type { DoorKind, DungeonMap, Entity, GameEvent, PlateFilter } from './types.js';
import { MOVING_WALL_MS } from './types.js';
import { entityAt } from './movement.js';
import { conditionsMet, getTile } from './map.js';

export type TriggerState = Record<string, boolean>;
/** Timed triggers: instant (simulation ms) at which they deactivate. */
export type TriggerTimers = Record<string, number>;

export function initialTriggers(map: DungeonMap): TriggerState {
  const t: TriggerState = {};
  for (const id of map.leverIds) t[id] = false;
  for (const id of map.plateIds) t[id] = false;
  return t;
}

/** Is there a living creature on the tile of a kind that can press the plate? */
function pressedBy(entities: readonly Entity[], x: number, y: number, by: PlateFilter): boolean {
  return entities.some(
    (e) => e.alive && e.x === x && e.y === y && (by === 'ANY' || (by === 'PLAYERS' ? e.kind === 'PLAYER' : e.kind === 'ENEMY')),
  );
}

/** Toggles a lever. Returns the new state. */
export function toggleLever(triggers: TriggerState, leverId: string): boolean {
  const next = !triggers[leverId];
  triggers[leverId] = next;
  return next;
}

/**
 * Recomputes plates according to the entities standing on them.
 *  - HOLD: active only while someone stands on it (cooperative puzzles). With a
 *    timer, it stays active for a few seconds after being released.
 *  - LATCH: stays active forever once stepped on.
 */
export function updatePlates(
  map: DungeonMap,
  triggers: TriggerState,
  entities: readonly Entity[],
  timers: TriggerTimers = {},
  now = 0,
): GameEvent[] {
  const events: GameEvent[] = [];
  for (const row of map.tiles) {
    for (const tile of row) {
      const plateId = tile.floor?.plateId;
      if (!plateId) continue;
      const pressed = pressedBy(entities, tile.x, tile.y, tile.floor?.plateBy ?? 'ANY');
      const was = !!triggers[plateId];
      let next: boolean;
      if (tile.floor?.plateMode === 'LATCH') {
        next = was || pressed;
      } else if (pressed) {
        next = true;
        delete timers[plateId];
      } else if (was && tile.floor?.plateTimer) {
        // Released: countdown before it rises again.
        const until = timers[plateId] ?? (timers[plateId] = now + tile.floor.plateTimer * 1000);
        next = now < until;
        if (!next) delete timers[plateId];
      } else {
        next = false;
      }
      if (next !== was) {
        triggers[plateId] = next;
        events.push({ type: 'TRIGGER', id: plateId, active: next });
        events.push({
          type: 'LOG',
          tone: 'info',
          text: next ? 'A pressure plate sinks with a click.' : 'A pressure plate rises again.',
        });
      }
    }
  }
  return events;
}

/** Timed levers that return to their place on their own. */
export function expireLevers(map: DungeonMap, triggers: TriggerState, timers: TriggerTimers, now: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (const id of map.leverIds) {
    const until = timers[id];
    if (until === undefined || now < until) continue;
    delete timers[id];
    if (!triggers[id]) continue;
    triggers[id] = false;
    events.push({ type: 'TRIGGER', id, active: false });
    events.push({ type: 'LOG', tone: 'warn', text: 'A lever clicks back into place.' });
  }
  return events;
}

/**
 * Applies the trigger state to the linked doors.
 * A door does not close if an entity is underneath (retried every tick).
 */
export function recomputeDoors(map: DungeonMap, triggers: TriggerState, entities: readonly Entity[], now = 0): GameEvent[] {
  const events: GameEvent[] = [];
  for (const door of map.doors.values()) {
    if (!door.lockedBy || door.lockedBy.length === 0) continue;
    const shouldOpen = conditionsMet(door.lockedBy, door.logic, triggers);
    if (shouldOpen === door.isOpen) continue;
    if (!shouldOpen && entityAt(entities, door.x, door.y)) continue;
    door.isOpen = shouldOpen;
    // The moving wall does not let anyone through until it finishes moving (see settleMovingWalls).
    if (door.kind === 'WALL' && shouldOpen) door.movingUntil = now + MOVING_WALL_MS;
    else delete door.movingUntil;
    events.push({ type: 'DOOR', id: door.id, isOpen: shouldOpen });
    events.push({ type: 'LOG', tone: shouldOpen ? 'success' : 'warn', text: DOOR_LOGS[door.kind][shouldOpen ? 0 : 1] });
  }
  return events;
}

/** Moving walls that have finished sinking clear the way. */
export function settleMovingWalls(map: DungeonMap, now: number): void {
  for (const door of map.doors.values()) {
    if (door.movingUntil !== undefined && now >= door.movingUntil) delete door.movingUntil;
  }
}

/** Message when each kind of door opens and closes. */
const DOOR_LOGS: Record<DoorKind, [string, string]> = {
  DOOR: ['The door slides upward with a screech.', 'The door slams shut.'],
  PORTCULLIS: ['The portcullis rises with a clatter of chains.', 'The portcullis drops with a crash.'],
  WALL: ['A wall recedes with a rumble of stone and sinks into the floor.', 'A wall rises from the floor and blocks the way.'],
};

/**
 * Can it be opened and closed by hand (F)? No links, and if it has a lock,
 * already unlocked with its key. A moving wall never: only its triggers move it.
 */
export function isManualDoor(door: { lockedBy?: string[]; key?: string; unlocked?: boolean; kind?: DoorKind }): boolean {
  if (door.kind === 'WALL') return false;
  if (door.lockedBy && door.lockedBy.length > 0) return false;
  return !door.key || !!door.unlocked;
}

/** Manual doors: F to open/close. */
export function toggleManualDoor(map: DungeonMap, entities: readonly Entity[], x: number, y: number): GameEvent[] {
  const door = getTile(map, x, y)?.door;
  if (!door || !isManualDoor(door)) return [];
  if (door.isOpen && entityAt(entities, x, y)) return [];
  door.isOpen = !door.isOpen;
  return [{ type: 'DOOR', id: door.id, isOpen: door.isOpen }];
}

export function doorStates(map: DungeonMap): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const d of map.doors.values()) out[d.id] = d.isOpen;
  return out;
}
