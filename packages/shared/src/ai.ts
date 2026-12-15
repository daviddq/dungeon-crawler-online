// IA básica de enemigos: detección por rango, persecución por casillas (BFS)
// y ataque con tiempo de preparación visible (telegraph): a la casilla frontal
// (cuerpo a cuerpo) o en línea recta (a distancia).
import type { Direction, DungeonMap, Entity, GameEvent } from './types.js';
import { ENEMIES } from './combat.js';
import { directionTo, manhattan, step } from './direction.js';
import { canMoveTo, entityAt, findPath, terrainCheck } from './movement.js';

export interface AIContext {
  map: DungeonMap;
  entities: readonly Entity[];
  emit(event: GameEvent): void;
  dealDamage(source: Entity, target: Entity, power: number, cause: 'MELEE' | 'SPELL'): void;
  moveEntity(entity: Entity, x: number, y: number): void;
  markDirty(): void;
}

/** ¿Bloquea un proyectil esta casilla? (los fosos no; muros, puertas cerradas y cofres sí). */
function blocksShot(map: DungeonMap, x: number, y: number): boolean {
  const t = terrainCheck(map, x, y);
  return !t.ok && t.reason !== 'PIT';
}

/**
 * Dirección de disparo si el objetivo está alineado, a `range` o menos y sin
 * nada en medio (ni terreno ni otras entidades). null si no hay tiro.
 */
export function lineOfFire(map: DungeonMap, entities: readonly Entity[], from: Entity, to: Entity, range: number): Direction | null {
  if (from.x !== to.x && from.y !== to.y) return null;
  const dist = manhattan(from.x, from.y, to.x, to.y);
  if (dist === 0 || dist > range) return null;
  const dir: Direction = to.x > from.x ? 'E' : to.x < from.x ? 'W' : to.y > from.y ? 'S' : 'N';
  for (let i = 1; i < dist; i++) {
    const p = step(from.x, from.y, dir, i);
    if (blocksShot(map, p.x, p.y) || entityAt(entities, p.x, p.y)) return null;
  }
  return dir;
}

function acquireTarget(ctx: AIContext, enemy: Entity, players: Entity[]): Entity | null {
  const ai = enemy.ai;
  if (!ai) return null;
  let best: Entity | null = null;
  let bestLen = Infinity;
  for (const p of players) {
    if (manhattan(enemy.x, enemy.y, p.x, p.y) > ai.aggroRange) continue;
    const path = findPath(ctx.map, ctx.entities, enemy, p, ai.aggroRange + 3, enemy.id);
    if (path && path.length <= ai.aggroRange + 2 && path.length < bestLen) {
      best = p;
      bestLen = path.length;
    }
  }
  return best;
}

export function updateEnemy(ctx: AIContext, enemy: Entity, now: number): void {
  const ai = enemy.ai;
  if (!enemy.alive || !ai || !enemy.enemyType) return;
  const def = ENEMIES[enemy.enemyType];
  // Los jugadores ausentes (sin conexión) no se persiguen ni se atacan.
  const players = ctx.entities.filter((e) => e.kind === 'PLAYER' && e.alive && !e.away);

  // 1) Preparando golpe: al terminar, golpea (esquivable).
  if (ai.state === 'WINDUP') {
    if (now < ai.windupUntil) return;
    if (def.range) {
      // Rayo en línea recta: impacta en lo primero que encuentra.
      let pos = { x: enemy.x, y: enemy.y };
      let hit: Entity | undefined;
      for (let i = 0; i < def.range; i++) {
        const next = step(pos.x, pos.y, enemy.facing);
        if (blocksShot(ctx.map, next.x, next.y)) break;
        pos = next;
        hit = entityAt(ctx.entities, pos.x, pos.y, enemy.id);
        if (hit) break;
      }
      ctx.emit({
        type: 'PROJECTILE',
        sourceId: enemy.id,
        fromX: enemy.x,
        fromY: enemy.y,
        toX: pos.x,
        toY: pos.y,
        ...(hit ? { targetId: hit.id } : {}),
      });
      if (hit?.kind === 'PLAYER') ctx.dealDamage(enemy, hit, def.attackPower, 'SPELL');
      else ctx.emit({ type: 'MISS', sourceId: enemy.id, x: pos.x, y: pos.y });
    } else {
      const front = step(enemy.x, enemy.y, enemy.facing);
      const victim = entityAt(players, front.x, front.y);
      if (victim) {
        ctx.dealDamage(enemy, victim, def.attackPower, 'MELEE');
      } else {
        ctx.emit({ type: 'MISS', sourceId: enemy.id, x: front.x, y: front.y });
      }
    }
    ai.state = 'CHASE';
    ai.nextAttackAt = ai.windupStartedAt + def.attackIntervalMs;
    ai.nextMoveAt = now + 250;
    ctx.markDirty();
    return;
  }

  // 2) Selección / mantenimiento de objetivo.
  let target = ai.targetId ? players.find((p) => p.id === ai.targetId) : undefined;
  if (!target) {
    const found = acquireTarget(ctx, enemy, players);
    if (!found) {
      if (ai.state !== 'IDLE') {
        ai.state = 'IDLE';
        ai.targetId = null;
        ctx.markDirty();
      }
      return;
    }
    target = found;
    ai.state = 'CHASE';
    ai.targetId = found.id;
    ai.nextMoveAt = now + 400;
    ai.nextAttackAt = Math.max(ai.nextAttackAt, now + 700);
    ctx.emit({ type: 'LOG', tone: 'warn', text: `¡${enemy.name} ha detectado a ${found.name}!` });
    ctx.markDirty();
  }

  if (manhattan(enemy.x, enemy.y, target.x, target.y) > ai.leashRange) {
    ai.state = 'IDLE';
    ai.targetId = null;
    ctx.markDirty();
    return;
  }

  // 3) A distancia: con tiro limpio, se queda quieto, se encara y dispara.
  if (def.range) {
    const dir = lineOfFire(ctx.map, ctx.entities, enemy, target, def.range);
    if (dir) {
      if (enemy.facing !== dir) {
        enemy.facing = dir;
        ai.nextAttackAt = Math.max(ai.nextAttackAt, now + 350);
        ctx.markDirty();
        return;
      }
      if (now >= ai.nextAttackAt) {
        ai.state = 'WINDUP';
        ai.windupStartedAt = now;
        ai.windupUntil = now + def.windupMs;
        ctx.emit({ type: 'WINDUP', sourceId: enemy.id, until: ai.windupUntil, x: target.x, y: target.y });
        ctx.markDirty();
      }
      return;
    }
  }

  // 3b) Cuerpo a cuerpo, adyacente: encararse y preparar ataque.
  const adj = directionTo(enemy.x, enemy.y, target.x, target.y);
  if (adj) {
    if (enemy.facing !== adj) {
      enemy.facing = adj;
      ai.nextAttackAt = Math.max(ai.nextAttackAt, now + 350);
      ctx.markDirty();
      return;
    }
    if (now >= ai.nextAttackAt) {
      ai.state = 'WINDUP';
      ai.windupStartedAt = now;
      ai.windupUntil = now + def.windupMs;
      ctx.emit({ type: 'WINDUP', sourceId: enemy.id, until: ai.windupUntil, x: target.x, y: target.y });
      ctx.markDirty();
    }
    return;
  }

  // 4) Perseguir por casillas.
  if (now < ai.nextMoveAt) return;
  const path = findPath(ctx.map, ctx.entities, enemy, target, 24, enemy.id);
  const next = path?.[0];
  if (!path) {
    ai.state = 'IDLE';
    ai.targetId = null;
    ctx.markDirty();
    return;
  }
  if (next && canMoveTo(ctx.map, ctx.entities, next.x, next.y, enemy.id).ok) {
    enemy.facing = directionTo(enemy.x, enemy.y, next.x, next.y) ?? enemy.facing;
    ctx.moveEntity(enemy, next.x, next.y);
    ai.nextMoveAt = now + def.moveIntervalMs;
  } else {
    ai.nextMoveAt = now + 300;
  }
}
