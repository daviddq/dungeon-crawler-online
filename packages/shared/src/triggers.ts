// Sistema de eventos de mazmorra: palancas y placas de presión activan
// disparadores; las puertas enlazadas se abren cuando se cumplen sus
// condiciones (todas o cualquiera; "!id" = disparador inactivo).
import type { DungeonMap, Entity, GameEvent, PlateFilter } from './types.js';
import { entityAt } from './movement.js';
import { conditionsMet, getTile } from './map.js';

export type TriggerState = Record<string, boolean>;
/** Disparadores temporizados: instante (ms de simulación) en que se desactivan. */
export type TriggerTimers = Record<string, number>;

export function initialTriggers(map: DungeonMap): TriggerState {
  const t: TriggerState = {};
  for (const id of map.leverIds) t[id] = false;
  for (const id of map.plateIds) t[id] = false;
  return t;
}

/** ¿Hay sobre la casilla alguna criatura viva de las que pueden hundir la placa? */
function pressedBy(entities: readonly Entity[], x: number, y: number, by: PlateFilter): boolean {
  return entities.some(
    (e) => e.alive && e.x === x && e.y === y && (by === 'ANY' || (by === 'PLAYERS' ? e.kind === 'PLAYER' : e.kind === 'ENEMY')),
  );
}

/** Alterna una palanca. Devuelve el nuevo estado. */
export function toggleLever(triggers: TriggerState, leverId: string): boolean {
  const next = !triggers[leverId];
  triggers[leverId] = next;
  return next;
}

/**
 * Recalcula placas según las entidades que hay encima.
 *  - HOLD: activa solo mientras alguien la pisa (puzles cooperativos). Con
 *    temporizador, sigue activa unos segundos después de soltarla.
 *  - LATCH: queda activada para siempre al pisarla.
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
        // Soltada: cuenta atrás antes de volver a subir.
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
          text: next ? 'Una placa de presión se hunde con un chasquido.' : 'Una placa de presión vuelve a subir.',
        });
      }
    }
  }
  return events;
}

/** Palancas temporizadas que vuelven solas a su sitio. */
export function expireLevers(map: DungeonMap, triggers: TriggerState, timers: TriggerTimers, now: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (const id of map.leverIds) {
    const until = timers[id];
    if (until === undefined || now < until) continue;
    delete timers[id];
    if (!triggers[id]) continue;
    triggers[id] = false;
    events.push({ type: 'TRIGGER', id, active: false });
    events.push({ type: 'LOG', tone: 'warn', text: 'Una palanca vuelve a su sitio con un chasquido.' });
  }
  return events;
}

/**
 * Aplica el estado de los disparadores a las puertas vinculadas.
 * Una puerta no se cierra si hay una entidad debajo (se reintenta cada tick).
 */
export function recomputeDoors(map: DungeonMap, triggers: TriggerState, entities: readonly Entity[]): GameEvent[] {
  const events: GameEvent[] = [];
  for (const door of map.doors.values()) {
    if (!door.lockedBy || door.lockedBy.length === 0) continue;
    const shouldOpen = conditionsMet(door.lockedBy, door.logic, triggers);
    if (shouldOpen === door.isOpen) continue;
    if (!shouldOpen && entityAt(entities, door.x, door.y)) continue;
    door.isOpen = shouldOpen;
    events.push({ type: 'DOOR', id: door.id, isOpen: shouldOpen });
    const gate = door.kind === 'PORTCULLIS';
    events.push({
      type: 'LOG',
      tone: shouldOpen ? 'success' : 'warn',
      text: shouldOpen
        ? gate ? 'La reja se eleva con un estruendo de cadenas.' : 'La puerta se desliza hacia arriba con un chirrido.'
        : gate ? 'La reja cae de golpe.' : 'La puerta se cierra de golpe.',
    });
  }
  return events;
}

/** ¿Se abre y cierra a mano (F)? Sin enlaces, y si tiene cerradura, ya abierta con su llave. */
export function isManualDoor(door: { lockedBy?: string[]; key?: string; unlocked?: boolean }): boolean {
  if (door.lockedBy && door.lockedBy.length > 0) return false;
  return !door.key || !!door.unlocked;
}

/** Puertas manuales: F para abrir/cerrar. */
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
