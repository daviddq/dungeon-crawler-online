// Authoritative simulation of a dungeon instance. Used as-is on the server
// (online mode) and inside the browser (offline mode).
import type {
  CharacterClass,
  DungeonMap,
  DungeonMapData,
  EnemyType,
  Entity,
  GameEvent,
  GameSnapshot,
  Loot,
  SkillId,
} from './types.js';
import type { PlayerCommand } from './protocol.js';
import type { AIContext } from './ai.js';
import { updateEnemy } from './ai.js';
import {
  applyDamage,
  applyHeal,
  applySkillCooldowns,
  BLOCK_MITIGATION,
  canUseSkill,
  CLASSES,
  computeDamage,
  ENEMIES,
  INTERRUPT_MS,
  isWarded,
  MOVE_COOLDOWN_MS,
  PLAYER_RESPAWN_MS,
  rollBlock,
  SKILLS,
  type Rng,
} from './combat.js';
import { manhattan, opposite, relativeToAbsolute, step, turn } from './direction.js';
import { getTile, parseDungeon } from './map.js';
import { canMoveTo, entityAt, terrainCheck } from './movement.js';
import {
  doorStates,
  expireLevers,
  initialTriggers,
  recomputeDoors,
  settleMovingWalls,
  toggleLever,
  toggleManualDoor,
  updatePlates,
  type TriggerState,
  type TriggerTimers,
} from './triggers.js';
import { KEY_COLOR_DEFS, keyName, POTION_HEAL } from './loot.js';

export const TICK_RATE_HZ = 20;
export const TICK_MS = 1000 / TICK_RATE_HZ;
const TRAP_DAMAGE = 8;
/** Network tolerance: we accept steps that arrive slightly early. */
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
  readonly timers: TriggerTimers = {};
  /** Opened chests, picked-up items and opened locks. */
  readonly used = new Set<string>();
  /** The party's shared loot (gold and keys). */
  readonly loot: Loot = { gold: 0, keys: {} };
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

  // ---------------------------------------------------------------- entities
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
      wardUntil: 0,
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

  /** Free tile nearest to the spawn point (BFS over terrain). */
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
      wardUntil: 0,
      stats: { ...cls.stats },
      characterClass,
    };
    this.entityMap.set(id, player);
    this.emit({ type: 'LOG', tone: 'system', text: `${name} enters ${this.map.name}.` });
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
    this.emit({ type: 'LOG', tone: 'system', text: `${p.name} leaves the dungeon.` });
    this.markDirty();
  }

  /**
   * Marks a player as away (connection lost) or present. They stay on their
   * tile and keep their slot, but enemies stop chasing them.
   */
  setPlayerAway(id: string, away: boolean): void {
    const p = this.entityMap.get(id);
    if (!p || p.kind !== 'PLAYER' || Boolean(p.away) === away) return;
    if (away) {
      p.away = true;
      for (const e of this.entityMap.values()) {
        if (e.ai?.targetId === id) {
          e.ai.targetId = null;
          e.ai.state = 'IDLE';
        }
      }
    } else {
      delete p.away;
    }
    this.emit({ type: 'LOG', tone: 'system', text: away ? `${p.name} lost the connection.` : `${p.name} is back.` });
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
    const blocked = rollBlock(target, source, this.rng);
    const warded = isWarded(target, this.now);
    // Shield and blessing do not stack: the one that protects most counts.
    const mitigation = Math.max(blocked ? BLOCK_MITIGATION : 0, warded ? (SKILLS.BLESSING.mitigation ?? 0) : 0);
    const amount = computeDamage({
      power,
      attack: source.stats.attack,
      defense: target.stats.defense,
      mitigation,
      rng: this.rng,
    });
    this.applyDamageTo(target, amount, { blocked, warded }, cause, source);
    // An attacked enemy targets its aggressor.
    if (target.ai && target.alive && source.kind === 'PLAYER' && target.ai.state === 'IDLE') {
      target.ai.state = 'CHASE';
      target.ai.targetId = source.id;
      target.ai.nextAttackAt = Math.max(target.ai.nextAttackAt, this.now + 600);
    }
  }

  private applyDamageTo(target: Entity, amount: number, guard: { blocked: boolean; warded: boolean }, cause: 'MELEE' | 'SPELL' | 'TRAP', source?: Entity) {
    const died = applyDamage(target, amount);
    this.emit({
      type: 'DAMAGE',
      targetId: target.id,
      amount,
      blocked: guard.blocked,
      ...(guard.warded ? { warded: true as const } : {}),
      cause,
      ...(source ? { sourceId: source.id } : {}),
    });
    if (died) {
      this.emit({ type: 'DEATH', entityId: target.id });
      if (target.kind === 'PLAYER') {
        target.respawnAt = this.now + PLAYER_RESPAWN_MS;
        this.emit({ type: 'LOG', tone: 'warn', text: `${target.name} has fallen.` });
      } else if (target.enemyType) {
        const def = ENEMIES[target.enemyType];
        this.loot.gold += def.gold;
        this.emit({ type: 'LOOT', playerId: source?.id ?? '', sourceId: target.id, gold: def.gold });
        this.emit({ type: 'LOG', tone: 'success', text: `${target.name} ${def.deathText}${def.gold > 0 ? ` (+${def.gold} gold)` : ''}` });
      }
    }
  }

  private onEnterTile(entity: Entity): void {
    const tile = getTile(this.map, entity.x, entity.y);
    if (!tile?.floor) return;
    if (tile.floor.trapType === 'SPIKES') {
      this.emit({ type: 'LOG', tone: 'warn', text: `Spikes burst from the floor beneath ${entity.name}!` });
      this.applyDamageTo(entity, TRAP_DAMAGE, { blocked: false, warded: false }, 'TRAP');
    }
    if (tile.floor.plateId) this.processTriggers();
    if (tile.floor.itemId && entity.kind === 'PLAYER' && entity.alive) this.pickUp(entity, tile.floor.itemId);
    if (tile.floor.isExit && entity.kind === 'PLAYER' && entity.alive && !this.clearedBy.has(entity.id)) {
      this.clearedBy.add(entity.id);
      this.emit({ type: 'CLEARED', playerId: entity.id });
      this.emit({ type: 'LOG', tone: 'success', text: `${entity.name} has cleared ${this.map.name}!` });
    }
  }

  private processTriggers(): void {
    for (const e of updatePlates(this.map, this.triggers, this.entities, this.timers, this.now)) this.emit(e);
    for (const e of recomputeDoors(this.map, this.triggers, this.entities, this.now)) this.emit(e);
  }

  /** Picks up a loose item when stepped on. */
  private pickUp(player: Entity, itemId: string): void {
    const item = this.map.items.get(itemId);
    if (!item || this.used.has(itemId)) return;
    if (item.type === 'POTION') {
      if (player.hp >= player.maxHp) {
        this.emit({ type: 'LOG', tone: 'info', text: 'A health potion. You do not need it right now.', onlyFor: player.id });
        return;
      }
      this.used.add(itemId);
      const healed = applyHeal(player, POTION_HEAL);
      this.emit({ type: 'LOOT', playerId: player.id, sourceId: itemId, gold: 0, potion: healed });
      this.emit({ type: 'HEAL', targetId: player.id, amount: healed });
      this.emit({ type: 'LOG', tone: 'success', text: `${player.name} drinks a potion from the floor (+${healed} HP).` });
      return;
    }
    this.used.add(itemId);
    if (item.type === 'GOLD') {
      this.loot.gold += item.amount;
      this.emit({ type: 'LOOT', playerId: player.id, sourceId: itemId, gold: item.amount });
      this.emit({ type: 'LOG', tone: 'success', text: `${player.name} picks up ${item.amount} gold coins.` });
    } else if (item.key) {
      this.loot.keys[item.key] = (this.loot.keys[item.key] ?? 0) + 1;
      this.emit({ type: 'LOOT', playerId: player.id, sourceId: itemId, gold: 0, key: item.key });
      this.emit({ type: 'LOG', tone: 'success', text: `${player.name} picks up a ${keyName(item.key)}.` });
    }
    this.markDirty();
  }

  /** Opens a chest: its contents go to the party (the potion, to whoever opens it). */
  private openChest(player: Entity, chestId: string, tell: (t: string, tone?: 'info' | 'warn') => void): void {
    const chest = this.map.chests.get(chestId);
    if (!chest) return;
    if (this.used.has(chestId)) {
      tell('The chest is empty.');
      return;
    }
    this.used.add(chestId);
    const parts: string[] = [];
    if (chest.gold > 0) {
      this.loot.gold += chest.gold;
      parts.push(`${chest.gold} gold coins`);
    }
    if (chest.key) {
      this.loot.keys[chest.key] = (this.loot.keys[chest.key] ?? 0) + 1;
      parts.push(`a ${keyName(chest.key)}`);
    }
    let healed = 0;
    if (chest.potion) {
      healed = applyHeal(player, POTION_HEAL);
      parts.push('a potion');
    }
    this.emit({
      type: 'LOOT',
      playerId: player.id,
      sourceId: chestId,
      gold: chest.gold,
      ...(chest.key ? { key: chest.key } : {}),
      ...(chest.potion ? { potion: healed } : {}),
    });
    if (healed > 0) this.emit({ type: 'HEAL', targetId: player.id, amount: healed });
    const list = parts.length === 0 ? 'nothing but dust' : parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
    this.emit({ type: 'LOG', tone: parts.length > 0 ? 'success' : 'info', text: `${player.name} opens a chest: ${list}.` });
    this.markDirty();
  }

  // ---------------------------------------------------------------- commands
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
          if (check.reason === 'DOOR_CLOSED') tell('The way is shut.');
          if (check.reason === 'PIT') tell('A bottomless pit blocks your way.', 'warn');
          return;
        }
        player.moveReadyAt = now + MOVE_COOLDOWN_MS;
        const from = { x: player.x, y: player.y };
        this.moveEntity(player, target.x, target.y);
        // Leaving a HOLD plate may deactivate it.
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
        tell('The lever is on the other side of the wall.');
        return;
      }
      const id = tile.wall.leverId;
      const active = toggleLever(this.triggers, id);
      const timer = tile.wall.leverTimer;
      if (active && timer) this.timers[id] = this.now + timer * 1000;
      else delete this.timers[id];
      this.emit({ type: 'TRIGGER', id, active });
      this.emit({
        type: 'LOG',
        tone: 'info',
        text: `${player.name} pulls a lever (${active ? 'up' : 'down'}).${active && timer ? ` A ticking starts: ${timer} s.` : ''}`,
      });
      this.processTriggers();
      return;
    }
    if (tile?.door?.kind === 'WALL') {
      // A closed moving wall behaves like any other wall.
      tell(tile.door.isOpen ? 'There is nothing to interact with.' : 'Just stone... or is it?');
      return;
    }
    if (tile?.door) {
      const door = tile.door;
      if (door.key && !door.unlocked) {
        const color = door.key;
        const have = this.loot.keys[color] ?? 0;
        if (have <= 0) {
          tell(`A lock set with a ${KEY_COLOR_DEFS[color].gem}. You need a ${keyName(color)}.`, 'warn');
          return;
        }
        this.loot.keys[color] = have - 1;
        door.unlocked = true;
        door.isOpen = true;
        this.used.add(door.id);
        this.emit({ type: 'UNLOCK', doorId: door.id, key: color, playerId: player.id });
        this.emit({ type: 'DOOR', id: door.id, isOpen: true });
        this.emit({ type: 'LOG', tone: 'success', text: `${player.name} unlocks the lock with the ${keyName(color)}.` });
        return;
      }
      if (door.lockedBy && door.lockedBy.length > 0) {
        tell(
          door.kind === 'PORTCULLIS'
            ? 'The portcullis will not budge. Some mechanism controls it.'
            : 'The door has no handle. Perhaps a lever nearby...',
        );
        return;
      }
      const evs = toggleManualDoor(this.map, this.entities, front.x, front.y);
      if (evs.length === 0) tell('Something is blocking the door.');
      for (const e of evs) this.emit(e);
      return;
    }
    if (tile?.floor?.chestId) {
      this.openChest(player, tile.floor.chestId, tell);
      return;
    }
    tell('There is nothing to interact with.');
  }

  private useSkill(player: Entity, skillId: SkillId, now: number, tell: (t: string, tone?: 'info' | 'warn') => void) {
    // Each class only has its own: the client does not choose which.
    if (!CLASSES[player.characterClass ?? 'WARRIOR'].skills.includes(skillId)) return;
    const def = SKILLS[skillId];
    const check = canUseSkill(player, skillId, now);
    if (!check.ok) {
      if (check.reason === 'COOLDOWN') tell(`${def.name} is still recharging.`);
      return;
    }
    const used = (to: { x: number; y: number }, target?: Entity) =>
      this.emit({ type: 'SKILL_USED', sourceId: player.id, skill: skillId, toX: to.x, toY: to.y, ...(target ? { targetId: target.id } : {}) });

    switch (def.kind) {
      case 'MELEE': {
        const front = step(player.x, player.y, player.facing);
        const target = entityAt(this.entities, front.x, front.y);
        applySkillCooldowns(player, skillId, now);
        used(front, target);
        if (target && target.kind === 'ENEMY') this.dealDamage(player, target, def.power ?? 10, 'MELEE');
        else this.emit({ type: 'MISS', sourceId: player.id, x: front.x, y: front.y });
        return;
      }
      case 'RAY': {
        applySkillCooldowns(player, skillId, now);
        let pos = { x: player.x, y: player.y };
        let hit: Entity | undefined;
        for (let i = 0; i < (def.range ?? 5); i++) {
          const next = step(pos.x, pos.y, player.facing);
          const terrain = terrainCheck(this.map, next.x, next.y);
          if (!terrain.ok && terrain.reason !== 'PIT') break;
          pos = next;
          const there = entityAt(this.entities, pos.x, pos.y);
          // The healing light passes through allies who do not need it.
          if (there && def.heal && there.kind === 'PLAYER' && there.hp >= there.maxHp) continue;
          hit = there;
          if (hit) break;
        }
        used(pos, hit);
        if (hit?.kind === 'ENEMY') this.dealDamage(player, hit, def.power ?? 10, 'SPELL');
        else if (hit && def.heal) this.emit({ type: 'HEAL', targetId: hit.id, sourceId: player.id, amount: applyHeal(hit, def.heal) });
        return;
      }
      case 'CHARGE': {
        const from = { x: player.x, y: player.y };
        const target = this.dash(player, player.facing, def.range ?? 1);
        if (!player.alive) return; // spikes on the way
        if (!target && player.x === from.x && player.y === from.y) {
          tell('There is no room to charge.');
          return;
        }
        applySkillCooldowns(player, skillId, now);
        used(player, target);
        if (!target) return;
        this.dealDamage(player, target, def.power ?? 10, 'MELEE');
        this.interrupt(player, target);
        return;
      }
      case 'RETREAT': {
        const from = { x: player.x, y: player.y };
        this.dash(player, opposite(player.facing), def.range ?? 1);
        if (!player.alive) return;
        if (player.x === from.x && player.y === from.y) {
          tell('There is no room to step back.');
          return;
        }
        applySkillCooldowns(player, skillId, now);
        used(player);
        return;
      }
      case 'BLINK': {
        // The farthest free tile; creatures in between do not get in the way.
        let to: { x: number; y: number } | null = null;
        for (let i = 1; i <= (def.range ?? 1); i++) {
          const next = step(player.x, player.y, player.facing, i);
          if (!terrainCheck(this.map, next.x, next.y).ok) break;
          if (!entityAt(this.entities, next.x, next.y)) to = next;
        }
        if (!to) {
          tell('There is nowhere to land.');
          return;
        }
        applySkillCooldowns(player, skillId, now);
        used(to);
        this.relocate(player, to);
        return;
      }
      case 'WARD': {
        applySkillCooldowns(player, skillId, now);
        for (const e of this.entityMap.values()) {
          if (e.kind !== 'PLAYER' || !e.alive || manhattan(e.x, e.y, player.x, player.y) > (def.range ?? 0)) continue;
          e.wardUntil = Math.max(e.wardUntil, now + (def.durationMs ?? 0));
        }
        used(player);
        return;
      }
      case 'HEAL': {
        if (player.hp >= player.maxHp) {
          tell('Your health is already full.');
          return;
        }
        applySkillCooldowns(player, skillId, now);
        const healed = applyHeal(player, def.heal ?? 0);
        used(player);
        this.emit({ type: 'HEAL', targetId: player.id, amount: healed });
        return;
      }
    }
  }

  /**
   * Moves a player tile by tile (plates, traps and items count) up to `tiles`
   * or the first obstacle. Returns the enemy that stopped them.
   */
  private dash(player: Entity, dir: Entity['facing'], tiles: number): Entity | undefined {
    for (let i = 0; ; i++) {
      const next = step(player.x, player.y, dir);
      const other = entityAt(this.entities, next.x, next.y);
      if (other) return other.kind === 'ENEMY' ? other : undefined;
      if (i >= tiles || !terrainCheck(this.map, next.x, next.y).ok) return undefined;
      this.relocate(player, next);
      if (!player.alive) return undefined;
    }
  }

  /** Moves a player outside a normal step and releases the plate they were on. */
  private relocate(player: Entity, to: { x: number; y: number }): void {
    const from = getTile(this.map, player.x, player.y);
    player.moveReadyAt = this.now + MOVE_COOLDOWN_MS;
    this.moveEntity(player, to.x, to.y);
    if (from?.floor?.plateId) this.processTriggers();
  }

  /** Cuts off the strike an enemy is winding up and delays the next one. */
  private interrupt(source: Entity, target: Entity): void {
    const ai = target.ai;
    if (!ai || !target.alive) return;
    if (ai.state === 'WINDUP') {
      ai.state = 'CHASE';
      ai.windupUntil = 0;
      this.emit({ type: 'INTERRUPT', sourceId: source.id, targetId: target.id });
      this.emit({ type: 'LOG', tone: 'success', text: `${source.name} interrupts ${target.name}.` });
    }
    ai.nextAttackAt = Math.max(ai.nextAttackAt, this.now + INTERRUPT_MS);
    this.markDirty();
  }

  // ---------------------------------------------------------------- loop
  /** Advances the simulation up to `now` (ms). Call at ~20 Hz. */
  update(now: number): void {
    this.now = Math.max(this.now, now);
    this.tick++;
    settleMovingWalls(this.map, this.now);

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
        e.wardUntil = 0;
        delete e.respawnAt;
        this.emit({ type: 'RESPAWN', entityId: e.id });
        this.emit({ type: 'LOG', tone: 'system', text: `${e.name} respawns at the entrance.` });
      }
    }

    for (const e of this.entities) {
      if (e.kind === 'ENEMY') updateEnemy(this, e, this.now);
    }

    // Timed levers that return on their own.
    for (const e of expireLevers(this.map, this.triggers, this.timers, this.now)) this.emit(e);
    // Plates with a countdown and doors that were waiting for the tile to clear.
    this.processTriggers();
  }

  /** Returns and empties the pending events. */
  drainEvents(): GameEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  /** true if something changed since the last call. */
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
      timers: { ...this.timers },
      used: [...this.used],
      loot: { gold: this.loot.gold, keys: { ...this.loot.keys } },
      clearedBy: [...this.clearedBy],
    };
  }
}
