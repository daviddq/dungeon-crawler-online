import type { Direction, MoveDirection, TurnDirection } from './types.js';
import { DIRECTIONS } from './types.js';

export const DIR_VECTORS: Record<Direction, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};

export function dirIndex(dir: Direction): number {
  return DIRECTIONS.indexOf(dir);
}

export function dirFromIndex(i: number): Direction {
  return DIRECTIONS[((i % 4) + 4) % 4] as Direction;
}

export function turn(dir: Direction, turnDir: TurnDirection): Direction {
  return dirFromIndex(dirIndex(dir) + (turnDir === 'RIGHT' ? 1 : -1));
}

export function opposite(dir: Direction): Direction {
  return dirFromIndex(dirIndex(dir) + 2);
}

/** Dirección absoluta resultante de un movimiento relativo a `facing`. */
export function relativeToAbsolute(facing: Direction, move: MoveDirection): Direction {
  const offset = { FORWARD: 0, STRAFE_RIGHT: 1, BACKWARD: 2, STRAFE_LEFT: 3 }[move];
  return dirFromIndex(dirIndex(facing) + offset);
}

export function step(x: number, y: number, dir: Direction, n = 1): { x: number; y: number } {
  const v = DIR_VECTORS[dir];
  return { x: x + v.dx * n, y: y + v.dy * n };
}

/** Dirección cardinal de (fx,fy) a (tx,ty) si son adyacentes ortogonalmente. */
export function directionTo(fx: number, fy: number, tx: number, ty: number): Direction | null {
  const dx = tx - fx;
  const dy = ty - fy;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
  if (dx === 1) return 'E';
  if (dx === -1) return 'W';
  if (dy === 1) return 'S';
  return 'N';
}

export function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}
