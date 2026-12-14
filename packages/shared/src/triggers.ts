// Sistema de eventos de mazmorra: palancas y placas de presión activan
// disparadores; las puertas enlazadas se abren cuando se cumplen sus
// condiciones (todas o cualquiera; "!id" = disparador inactivo).
import type { DoorKind, DungeonMap, Entity, GameEvent, PlateFilter } from './types.js';
import { MOVING_WALL_MS } from './types.js';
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
export function recomputeDoors(map: DungeonMap, triggers: TriggerState, entities: readonly Entity[], now = 0): GameEvent[] {
  const events: GameEvent[] = [];
  for (const door of map.doors.values()) {
    if (!door.lockedBy || door.lockedBy.length === 0) continue;
    const shouldOpen = conditionsMet(door.lockedBy, door.logic, triggers);
    if (shouldOpen === door.isOpen) continue;
    if (!shouldOpen && entityAt(entities, door.x, door.y)) continue;
    door.isOpen = shouldOpen;
    // El muro móvil no deja pasar hasta que termina de moverse (ver settleMovingWalls).
    if (door.kind === 'WALL' && shouldOpen) door.movingUntil = now + MOVING_WALL_MS;
    else delete door.movingUntil;
    events.push({ type: 'DOOR', id: door.id, isOpen: shouldOpen });
    events.push({ type: 'LOG', tone: shouldOpen ? 'success' : 'warn', text: DOOR_LOGS[door.kind][shouldOpen ? 0 : 1] });
  }
  return events;
}

/** Los muros móviles que han terminado de hundirse dejan libre el paso. */
export function settleMovingWalls(map: DungeonMap, now: number): void {
  for (const door of map.doors.values()) {
    if (door.movingUntil !== undefined && now >= door.movingUntil) delete door.movingUntil;
  }
}

/** Mensaje al abrirse y al cerrarse cada tipo de puerta. */
const DOOR_LOGS: Record<DoorKind, [string, string]> = {
  DOOR: ['La puerta se desliza hacia arriba con un chirrido.', 'La puerta se cierra de golpe.'],
  PORTCULLIS: ['La reja se eleva con un estruendo de cadenas.', 'La reja cae de golpe.'],
  WALL: ['Un muro retrocede con un rumor de piedra y se hunde en el suelo.', 'Un muro emerge del suelo y cierra el paso.'],
};

/**
 * ¿Se abre y cierra a mano (F)? Sin enlaces, y si tiene cerradura, ya abierta
 * con su llave. Un muro móvil nunca: solo lo mueven sus disparadores.
 */
export function isManualDoor(door: { lockedBy?: string[]; key?: string; unlocked?: boolean; kind?: DoorKind }): boolean {
  if (door.kind === 'WALL') return false;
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
