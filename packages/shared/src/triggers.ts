// Sistema de eventos de mazmorra: palancas y placas de presión activan
// disparadores; las puertas se abren cuando TODOS sus disparadores están activos.
import type { DungeonMap, Entity, GameEvent } from './types.js';
import { entityAt } from './movement.js';
import { getTile } from './map.js';

export type TriggerState = Record<string, boolean>;

export function initialTriggers(map: DungeonMap): TriggerState {
  const t: TriggerState = {};
  for (const id of map.leverIds) t[id] = false;
  for (const id of map.plateIds) t[id] = false;
  return t;
}

/** Alterna una palanca. Devuelve el nuevo estado. */
export function toggleLever(triggers: TriggerState, leverId: string): boolean {
  const next = !triggers[leverId];
  triggers[leverId] = next;
  return next;
}

/**
 * Recalcula placas según las entidades que hay encima.
 *  - HOLD: activa solo mientras alguien la pisa (puzles cooperativos).
 *  - LATCH: queda activada para siempre al pisarla.
 */
export function updatePlates(map: DungeonMap, triggers: TriggerState, entities: readonly Entity[]): GameEvent[] {
  const events: GameEvent[] = [];
  for (const row of map.tiles) {
    for (const tile of row) {
      const plateId = tile.floor?.plateId;
      if (!plateId) continue;
      const pressed = !!entityAt(entities, tile.x, tile.y);
      const was = !!triggers[plateId];
      const next = tile.floor?.plateMode === 'LATCH' ? was || pressed : pressed;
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

/**
 * Aplica el estado de los disparadores a las puertas vinculadas.
 * Una puerta no se cierra si hay una entidad debajo (se reintenta cada tick).
 */
export function recomputeDoors(map: DungeonMap, triggers: TriggerState, entities: readonly Entity[]): GameEvent[] {
  const events: GameEvent[] = [];
  for (const door of map.doors.values()) {
    if (!door.lockedBy || door.lockedBy.length === 0) continue;
    const shouldOpen = door.lockedBy.every((id) => triggers[id] === true);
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

/** Puertas manuales (sin disparadores): F para abrir/cerrar. */
export function toggleManualDoor(map: DungeonMap, entities: readonly Entity[], x: number, y: number): GameEvent[] {
  const door = getTile(map, x, y)?.door;
  if (!door || (door.lockedBy && door.lockedBy.length > 0)) return [];
  if (door.isOpen && entityAt(entities, x, y)) return [];
  door.isOpen = !door.isOpen;
  return [{ type: 'DOOR', id: door.id, isOpen: door.isOpen }];
}

export function doorStates(map: DungeonMap): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const d of map.doors.values()) out[d.id] = d.isOpen;
  return out;
}
