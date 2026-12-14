import type { DungeonMap, Entity, MoveBlockReason } from './types.js';
import { getTile, inBounds } from './map.js';

export type MoveCheck = { ok: true } | { ok: false; reason: MoveBlockReason };

/** Entidad viva que ocupa (x,y), ignorando opcionalmente una. */
export function entityAt(entities: Iterable<Entity>, x: number, y: number, ignoreId?: string): Entity | undefined {
  for (const e of entities) {
    if (e.alive && e.x === x && e.y === y && e.id !== ignoreId) return e;
  }
  return undefined;
}

/** ¿Es la casilla transitable por su terreno (sin tener en cuenta entidades)? */
export function terrainCheck(map: DungeonMap, x: number, y: number): MoveCheck {
  if (!inBounds(map, x, y)) return { ok: false, reason: 'OUT_OF_BOUNDS' };
  const tile = getTile(map, x, y);
  if (!tile || tile.type === 'WALL') return { ok: false, reason: 'WALL' };
  if (tile.type === 'PIT') return { ok: false, reason: 'PIT' };
  // Un muro móvil abriéndose sigue ocupando la casilla hasta que termina de hundirse.
  if (tile.door && (!tile.door.isOpen || tile.door.movingUntil !== undefined)) return { ok: false, reason: 'DOOR_CLOSED' };
  if (tile.floor?.chestId) return { ok: false, reason: 'OBJECT' };
  return { ok: true };
}

/**
 * Validación autoritativa de movimiento: paredes, fosos, puertas cerradas y
 * ocupación (dos entidades no pueden compartir casilla).
 */
export function canMoveTo(
  map: DungeonMap,
  entities: Iterable<Entity>,
  x: number,
  y: number,
  ignoreId?: string,
): MoveCheck {
  const terrain = terrainCheck(map, x, y);
  if (!terrain.ok) return terrain;
  if (entityAt(entities, x, y, ignoreId)) return { ok: false, reason: 'OCCUPIED' };
  return { ok: true };
}

/**
 * Camino más corto (BFS, 4 vecinos) de `from` a `to`. Las casillas ocupadas
 * por otras entidades se consideran bloqueadas, salvo el destino.
 * Devuelve la lista de pasos (sin la casilla de origen) o null.
 */
export function findPath(
  map: DungeonMap,
  entities: readonly Entity[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  maxDepth = 32,
  selfId?: string,
): { x: number; y: number }[] | null {
  if (from.x === to.x && from.y === to.y) return [];
  const key = (x: number, y: number) => y * map.width + x;
  const prev = new Map<number, number>();
  const depth = new Map<number, number>();
  const start = key(from.x, from.y);
  const goal = key(to.x, to.y);
  const queue: number[] = [start];
  depth.set(start, 0);
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++] as number;
    const d = depth.get(cur) ?? 0;
    if (d >= maxDepth) continue;
    const cx = cur % map.width;
    const cy = Math.floor(cur / map.width);
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = key(nx, ny);
      if (depth.has(k)) continue;
      if (!terrainCheck(map, nx, ny).ok) continue;
      if (k !== goal && entityAt(entities, nx, ny, selfId)) continue;
      depth.set(k, d + 1);
      prev.set(k, cur);
      if (k === goal) {
        const path: { x: number; y: number }[] = [];
        let p = goal;
        while (p !== start) {
          path.unshift({ x: p % map.width, y: Math.floor(p / map.width) });
          p = prev.get(p) as number;
        }
        return path;
      }
      queue.push(k);
    }
  }
  return null;
}
