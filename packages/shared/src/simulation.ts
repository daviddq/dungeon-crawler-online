// Simulación autoritativa de una instancia de mazmorra. Se usa tal cual en el
// servidor (modo online) y dentro del navegador (modo offline).
import type {
  CharacterClass,
  DungeonMap,
  DungeonMapData,
  EnemyType,
  Entity,
  GameEvent,
  GameSnapshot,
} from './types.js';
import type { PlayerCommand } from './protocol.js';
import type { AIContext } from './ai.js';
import { updateEnemy } from './ai.js';
import {
  applyDamage,
  applyHeal,
  applySkillCooldowns,
  canUseSkill,
  CLASSES,
  computeDamage,
  ENEMIES,
  isBlocking,
  MOVE_COOLDOWN_MS,
  PLAYER_RESPAWN_MS,
  SKILLS,
  type Rng,
} from './combat.js';
import { opposite, relativeToAbsolute, step, turn } from './direction.js';
import { getTile, parseDungeon } from './map.js';
import { canMoveTo, entityAt, terrainCheck } from './movement.js';
import {
  doorStates,
  initialTriggers,
  recomputeDoors,
  toggleLever,
  toggleManualDoor,
  updatePlates,
  type TriggerState,
} from './triggers.js';

export const TICK_RATE_HZ = 20;
export const TICK_MS = 1000 / TICK_RATE_HZ;
const TRAP_DAMAGE = 8;
/** Tolerancia de red: aceptamos pasos que llegan un poco antes de tiempo. */
const MOVE_TOLERANCE_MS = 40;
const TURN_COOLDOWN_MS = 120;

export interface SimulationOptions {
  rng?: Rng;
  now?: number;
}

export function cloneEntity(e: Entity): Entity {
  return {
    ...e,
    stats: { ...e.stats },
    skillCooldowns: { ...e.skillCooldowns },
    ...(e.ai ? { ai: { ...e.ai } } : {}),
  };
}

export class DungeonSimulation implements AIContext {
  readonly data: DungeonMapData;
  readonly map: DungeonMap;
  readonly triggers: TriggerState;
  readonly clearedBy = new Set<string>();
  private readonly entityMap = new Map<string, Entity>();
  private pending: GameEvent[] = [];
  private dirty = true;
  private readonly rng: Rng;
  tick = 0;
  now: number;

  constructor(data: DungeonMapData, opts: SimulationOptions = {}) {
    this.data = data;
    this.map = parseDungeon(data);
    this.triggers = initialTriggers(this.map);
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? 0;
    for (const e of data.enemies ?? []) this.spawnEnemy(e.id, e.type, e.x, e.y, e.facing);
    recomputeDoors(this.map, this.triggers, this.entities);
  }

  // ---------------------------------------------------------------- entidades
  get entities(): Entity[] {
    return [...this.entityMap.values()];
  }

  getEntity(id: string): Entity | undefined {
    return this.entityMap.get(id);
  }

  private spawnEnemy(id: string, type: EnemyType, x: number, y: number, facing: Entity['facing']) {
    const def = ENEMIES[type];
    this.entityMap.set(id, {
      id,
      kind: 'ENEMY',
      name: def.name,
      x,
      y,
      facing,
      hp: def.maxHp,
      maxHp: def.maxHp,
      alive: true,
      cooldownUntil: 0,
      skillCooldowns: {},
      moveReadyAt: 0,
      blockUntil: 0,
      stats: { ...def.stats },
      enemyType: type,
      ai: {
        state: 'IDLE',
        targetId: null,
        aggroRange: def.aggroRange,
        leashRange: def.leashRange,
        nextMoveAt: 0,
        nextAttackAt: 0,
        windupUntil: 0,
        windupStartedAt: 0,
      },
    });
  }

  /** Casilla libre más cercana al punto de aparición (BFS sobre terreno). */
  private findFreeSpawn(): { x: number; y: number } {
    const { spawn } = this.map;
    const seen = new Set<string>();
    const queue = [{ x: spawn.x, y: spawn.y }];
    while (queue.length > 0) {
      const p = queue.shift() as { x: number; y: number };
      const k = `${p.x},${p.y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!terrainCheck(this.map, p.x, p.y).ok) continue;
      if (!entityAt(this.entities, p.x, p.y)) return p;
      for (const d of ['N', 'E', 'S', 'W'] as const) queue.push(step(p.x, p.y, d));
    }
    return { x: spawn.x, y: spawn.y };
  }

  addPlayer(id: string, name: string, characterClass: CharacterClass): Entity {
    const cls = CLASSES[characterClass];
    const pos = this.findFreeSpawn();
    const player: Entity = {
      id,
      kind: 'PLAYER',
      name,
      x: pos.x,
      y: pos.y,
      facing: this.map.spawn.facing,
      hp: cls.maxHp,
      maxHp: cls.maxHp,
      alive: true,
      cooldownUntil: 0,
      skillCooldowns: {},
      moveReadyAt: 0,
      blockUntil: 0,
      stats: { ...cls.stats },
      characterClass,
    };
    this.entityMap.set(id, player);
    this.emit({ type: 'LOG', tone: 'system', text: `${name} entra en ${this.map.name}.` });
    this.markDirty();
    return player;
  }

  removePlayer(id: string): void {
    const p = this.entityMap.get(id);
    if (!p) return;
    this.entityMap.delete(id);
    for (const e of this.entityMap.values()) {
      if (e.ai?.targetId === id) {
        e.ai.targetId = null;
        e.ai.state = 'IDLE';
      }
    }
    this.emit({ type: 'LOG', tone: 'system', text: `${p.name} abandona la mazmorra.` });
    this.markDirty();
  }

  playerCount(): number {
    let n = 0;
    for (const e of this.entityMap.values()) if (e.kind === 'PLAYER') n++;
    return n;
  }

  // ---------------------------------------------------------------- AIContext
  emit(event: GameEvent): void {
    this.pending.push(event);
    this.dirty = true;
  }

  markDirty(): void {
    this.dirty = true;
  }

  moveEntity(entity: Entity, x: number, y: number): void {
    entity.x = x;
    entity.y = y;
    this.markDirty();
    this.onEnterTile(entity);
  }

  dealDamage(source: Entity, target: Entity, power: number, cause: 'MELEE' | 'SPELL'): void {
    const blocking = isBlocking(target, this.now);
    const amount = computeDamage({
      power,
      attack: source.stats.attack,
      defense: target.stats.defense,
      blocking,
      rng: this.rng,
    });
    this.applyDamageTo(target, amount, blocking, cause, source);
    // Un enemigo atacado fija como objetivo a su agresor.
    if (target.ai && target.alive && source.kind === 'PLAYER' && target.ai.state === 'IDLE') {
      target.ai.state = 'CHASE';
      target.ai.targetId = source.id;
      target.ai.nextAttackAt = Math.max(target.ai.nextAttackAt, this.now + 600);
    }
  }

  private applyDamageTo(target: Entity, amount: number, blocked: boolean, cause: 'MELEE' | 'SPELL' | 'TRAP', source?: Entity) {
    const died = applyDamage(target, amount);
    this.emit({
      type: 'DAMAGE',
      targetId: target.id,
      amount,
      blocked,
      cause,
      ...(source ? { sourceId: source.id } : {}),
    });
    if (died) {
      this.emit({ type: 'DEATH', entityId: target.id });
      if (target.kind === 'PLAYER') {
        target.respawnAt = this.now + PLAYER_RESPAWN_MS;
        this.emit({ type: 'LOG', tone: 'warn', text: `${target.name} ha caído.` });
      } else {
        this.emit({ type: 'LOG', tone: 'success', text: `${target.name} se desmorona en un montón de huesos.` });
      }
    }
  }

  private onEnterTile(entity: Entity): void {
    const tile = getTile(this.map, entity.x, entity.y);
    if (!tile?.floor) return;
    if (tile.floor.trapType === 'SPIKES') {
      this.emit({ type: 'LOG', tone: 'warn', text: `¡Unas púas brotan del suelo bajo ${entity.name}!` });
      this.applyDamageTo(entity, TRAP_DAMAGE, false, 'TRAP');
    }
    if (tile.floor.plateId) this.processTriggers();
    if (tile.floor.isExit && entity.kind === 'PLAYER' && entity.alive && !this.clearedBy.has(entity.id)) {
      this.clearedBy.add(entity.id);
      this.emit({ type: 'CLEARED', playerId: entity.id });
      this.emit({ type: 'LOG', tone: 'success', text: `¡${entity.name} ha superado ${this.map.name}!` });
    }
  }

  private processTriggers(): void {
    for (const e of updatePlates(this.map, this.triggers, this.entities)) this.emit(e);
    for (const e of recomputeDoors(this.map, this.triggers, this.entities)) this.emit(e);
  }

  // ---------------------------------------------------------------- comandos
  handleCommand(playerId: string, cmd: PlayerCommand, now: number): void {
    this.now = Math.max(this.now, now);
    const player = this.entityMap.get(playerId);
    if (!player || player.kind !== 'PLAYER') return;
    const tell = (text: string, tone: 'info' | 'warn' = 'info') =>
      this.emit({ type: 'LOG', tone, text, onlyFor: playerId });

    if (cmd.type === 'CHAT') {
      this.emit({ type: 'CHAT', fromId: playerId, name: player.name, text: cmd.text });
      return;
    }
    if (!player.alive) {
      if (cmd.type === 'MOVE' || cmd.type === 'TURN') this.emit({ type: 'BUMP', entityId: playerId, reason: 'DEAD' });
      return;
    }

    switch (cmd.type) {
      case 'MOVE': {
        if (now + MOVE_TOLERANCE_MS < player.moveReadyAt) {
          this.emit({ type: 'BUMP', entityId: playerId, reason: 'COOLDOWN' });
          return;
        }
        const dir = relativeToAbsolute(player.facing, cmd.dir);
        const target = step(player.x, player.y, dir);
        const check = canMoveTo(this.map, this.entities, target.x, target.y, player.id);
        if (!check.ok) {
          this.emit({ type: 'BUMP', entityId: playerId, reason: check.reason });
          if (check.reason === 'DOOR_CLOSED') tell('El paso está cerrado.');
          if (check.reason === 'PIT') tell('Un foso sin fondo te corta el paso.', 'warn');
          return;
        }
        player.moveReadyAt = now + MOVE_COOLDOWN_MS;
        const from = { x: player.x, y: player.y };
        this.moveEntity(player, target.x, target.y);
        // Al salir de una placa HOLD puede desactivarse.
        if (getTile(this.map, from.x, from.y)?.floor?.plateId) this.processTriggers();
        return;
      }
      case 'TURN': {
        if (now + MOVE_TOLERANCE_MS < player.moveReadyAt) return;
        player.facing = turn(player.facing, cmd.dir);
        player.moveReadyAt = now + TURN_COOLDOWN_MS;
        this.markDirty();
        return;
      }
      case 'INTERACT':
        this.interact(player, tell);
        return;
      case 'SKILL':
        this.useSkill(player, cmd.skill, now, tell);
        return;
    }
  }

  private interact(player: Entity, tell: (t: string, tone?: 'info' | 'warn') => void) {
    const front = step(player.x, player.y, player.facing);
    const tile = getTile(this.map, front.x, front.y);
    if (tile?.type === 'WALL' && tile.wall?.leverId) {
      if (tile.wall.leverFace !== opposite(player.facing)) {
        tell('La palanca está al otro lado del muro.');
        return;
      }
      const active = toggleLever(this.triggers, tile.wall.leverId);
      this.emit({ type: 'TRIGGER', id: tile.wall.leverId, active });
      this.emit({ type: 'LOG', tone: 'info', text: `${player.name} acciona una palanca (${active ? 'arriba' : 'abajo'}).` });
      this.processTriggers();
      return;
    }
    if (tile?.door) {
      if (tile.door.lockedBy && tile.door.lockedBy.length > 0) {
        tell(
          tile.door.kind === 'PORTCULLIS'
            ? 'La reja no cede. Algún mecanismo la controla.'
            : 'La puerta no tiene picaporte. Quizá una palanca cercana...',
        );
        return;
      }
      const evs = toggleManualDoor(this.map, this.entities, front.x, front.y);
      if (evs.length === 0) tell('Algo bloquea la puerta.');
      for (const e of evs) this.emit(e);
      return;
    }
    tell('No hay nada con lo que interactuar.');
  }

  private useSkill(player: Entity, skillId: keyof typeof SKILLS, now: number, tell: (t: string, tone?: 'info' | 'warn') => void) {
    const def = SKILLS[skillId];
    const check = canUseSkill(player, skillId, now);
    if (!check.ok) {
      if (check.reason === 'COOLDOWN') tell(`${def.name} aún se está recargando.`);
      return;
    }
    switch (def.kind) {
      case 'MELEE': {
        const front = step(player.x, player.y, player.facing);
        const target = entityAt(this.entities, front.x, front.y);
        applySkillCooldowns(player, skillId, now);
        this.emit({ type: 'SKILL_USED', sourceId: player.id, skill: skillId, toX: front.x, toY: front.y, ...(target ? { targetId: target.id } : {}) });
        if (target && target.kind === 'ENEMY') this.dealDamage(player, target, def.power ?? 10, 'MELEE');
        else this.emit({ type: 'MISS', sourceId: player.id, x: front.x, y: front.y });
        return;
      }
      case 'SPELL': {
        applySkillCooldowns(player, skillId, now);
        let pos = { x: player.x, y: player.y };
        let hit: Entity | undefined;
        for (let i = 0; i < (def.range ?? 5); i++) {
          const next = step(pos.x, pos.y, player.facing);
          const terrain = terrainCheck(this.map, next.x, next.y);
          if (!terrain.ok && terrain.reason !== 'PIT') break;
          pos = next;
          hit = entityAt(this.entities, pos.x, pos.y);
          if (hit) break;
        }
        this.emit({ type: 'SKILL_USED', sourceId: player.id, skill: skillId, toX: pos.x, toY: pos.y, ...(hit ? { targetId: hit.id } : {}) });
        if (hit && hit.kind === 'ENEMY') this.dealDamage(player, hit, def.power ?? 10, 'SPELL');
        return;
      }
      case 'BUFF': {
        applySkillCooldowns(player, skillId, now);
        player.blockUntil = now + (def.durationMs ?? 2000);
        this.emit({ type: 'SKILL_USED', sourceId: player.id, skill: skillId, toX: player.x, toY: player.y });
        return;
      }
      case 'HEAL': {
        if (player.hp >= player.maxHp) {
          tell('Ya tienes la salud al máximo.');
          return;
        }
        applySkillCooldowns(player, skillId, now);
        const healed = applyHeal(player, def.heal ?? 0);
        this.emit({ type: 'SKILL_USED', sourceId: player.id, skill: skillId, toX: player.x, toY: player.y });
        this.emit({ type: 'HEAL', targetId: player.id, amount: healed });
        return;
      }
    }
  }

  // ---------------------------------------------------------------- bucle
  /** Avanza la simulación hasta `now` (ms). Llamar a ~20 Hz. */
  update(now: number): void {
    this.now = Math.max(this.now, now);
    this.tick++;

    for (const e of this.entityMap.values()) {
      if (e.kind === 'PLAYER' && !e.alive && e.respawnAt !== undefined && this.now >= e.respawnAt) {
        const pos = this.findFreeSpawn();
        e.x = pos.x;
        e.y = pos.y;
        e.facing = this.map.spawn.facing;
        e.hp = e.maxHp;
        e.alive = true;
        e.cooldownUntil = 0;
        e.skillCooldowns = {};
        e.blockUntil = 0;
        delete e.respawnAt;
        this.emit({ type: 'RESPAWN', entityId: e.id });
        this.emit({ type: 'LOG', tone: 'system', text: `${e.name} reaparece en la entrada.` });
      }
    }

    for (const e of this.entities) {
      if (e.kind === 'ENEMY') updateEnemy(this, e, this.now);
    }

    // Puertas que esperaban a que se despejara la casilla.
    this.processTriggers();
  }

  /** Devuelve y vacía los eventos pendientes. */
  drainEvents(): GameEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  /** true si algo cambió desde la última llamada. */
  consumeDirty(): boolean {
    const d = this.dirty;
    this.dirty = false;
    return d;
  }

  snapshot(): GameSnapshot {
    return {
      tick: this.tick,
      now: this.now,
      entities: this.entities.map(cloneEntity),
      doors: doorStates(this.map),
      triggers: { ...this.triggers },
      clearedBy: [...this.clearedBy],
    };
  }
}
