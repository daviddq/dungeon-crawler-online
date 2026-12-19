// Combat formulas and cooldowns. All pure; randomness is injected (rng).
import type { CharacterClass, CombatStats, EnemyType, Entity, SkillId } from './types.js';
import { DIR_VECTORS } from './direction.js';

export type Rng = () => number;

/** Global cooldown after using any skill that triggers it. */
export const GLOBAL_COOLDOWN_MS = 800;
/** Minimum time between tile steps (matches the visual interpolation). */
export const MOVE_COOLDOWN_MS = 170;
export const PLAYER_RESPAWN_MS = 4000;

/** An interrupted enemy cannot wind up another strike until this time has passed. */
export const INTERRUPT_MS = 1500;
/** Share of the damage avoided by a hit blocked with the shield. */
export const BLOCK_MITIGATION = 0.7;
/** Cap on the block chance (%), whatever its source. */
export const MAX_BLOCK_CHANCE = 40;

/**
 * MELEE: hits the front tile. RAY: projectile in a straight line.
 * CHARGE: advances and hits whatever it finds. BLINK: jumps forward, also
 * over creatures. RETREAT: steps back without turning. WARD: reduces the damage
 * of the nearby party. HEAL: heals the caster.
 */
export type SkillKind = 'MELEE' | 'RAY' | 'CHARGE' | 'BLINK' | 'RETREAT' | 'WARD' | 'HEAL';

export interface SkillDef {
  id: SkillId;
  name: string;
  /** Fallback emoji: the client paints public/skills/<id>.webp over it. */
  icon: string;
  cooldownMs: number;
  /** Answers to a telegraphed hit (key 2) and the potion do not use it. */
  triggersGcd: boolean;
  kind: SkillKind;
  power?: number;
  /** Reach in tiles: of the projectile, the movement or the blessing. */
  range?: number;
  durationMs?: number;
  /** Fraction of damage avoided while it lasts (blessing). */
  mitigation?: number;
  /** HP it restores: to the caster (HEAL) or to the ally hit (RAY). */
  heal?: number;
  description: string;
}

export const SKILLS: Record<SkillId, SkillDef> = {
  // Warrior
  HEAVY_STRIKE: {
    id: 'HEAVY_STRIKE', name: 'Heavy Strike', icon: '⚔️', cooldownMs: 1500, triggersGcd: true,
    kind: 'MELEE', power: 18, description: 'Slow, heavy blow to the front tile.',
  },
  CHARGE: {
    id: 'CHARGE', name: 'Charge', icon: '🐂', cooldownMs: 6000, triggersGcd: false,
    kind: 'CHARGE', power: 10, range: 2, description: 'Advance up to 2 tiles and hit the enemy you meet. Interrupts the strike it is winding up.',
  },
  THROWN_AXE: {
    id: 'THROWN_AXE', name: 'Axe', icon: '🪓', cooldownMs: 4000, triggersGcd: true,
    kind: 'RAY', power: 16, range: 4, description: 'Throwing axe in a straight line (4 tiles).',
  },
  // Mage
  ARCANE_TOUCH: {
    id: 'ARCANE_TOUCH', name: 'Arcane Touch', icon: '🖐️', cooldownMs: 1300, triggersGcd: true,
    kind: 'MELEE', power: 11, description: 'Weak discharge to the front tile.',
  },
  BLINK: {
    id: 'BLINK', name: 'Blink', icon: '🌀', cooldownMs: 6000, triggersGcd: false,
    kind: 'BLINK', range: 2, description: 'Jump 2 tiles forward, also over an enemy. Cannot cross walls, closed doors or pits.',
  },
  ARCANE_BOLT: {
    id: 'ARCANE_BOLT', name: 'Arcane Bolt', icon: '✨', cooldownMs: 3500, triggersGcd: true,
    kind: 'RAY', power: 26, range: 5, description: 'Powerful ray in a straight line (5 tiles).',
  },
  // Ranger
  DAGGER: {
    id: 'DAGGER', name: 'Dagger', icon: '🗡️', cooldownMs: 900, triggersGcd: true,
    kind: 'MELEE', power: 9, description: 'Quick stab to the front tile. Not very effective against armored enemies.',
  },
  STEP_BACK: {
    id: 'STEP_BACK', name: 'Step Back', icon: '💨', cooldownMs: 5000, triggersGcd: false,
    kind: 'RETREAT', range: 2, description: 'Step back up to 2 tiles while still facing forward.',
  },
  LONG_SHOT: {
    id: 'LONG_SHOT', name: 'Long Shot', icon: '🏹', cooldownMs: 3000, triggersGcd: true,
    kind: 'RAY', power: 20, range: 7, description: 'Long-range arrow in a straight line (7 tiles).',
  },
  // Cleric
  MACE: {
    id: 'MACE', name: 'Mace', icon: '🔨', cooldownMs: 1300, triggersGcd: true,
    kind: 'MELEE', power: 13, description: 'Mace blow to the front tile.',
  },
  BLESSING: {
    id: 'BLESSING', name: 'Blessing', icon: '🕊️', cooldownMs: 8000, triggersGcd: false,
    kind: 'WARD', range: 2, durationMs: 2500, mitigation: 0.6, description: 'For 2.5 s, you and allies within 2 tiles take 60% less damage.',
  },
  HOLY_LIGHT: {
    id: 'HOLY_LIGHT', name: 'Holy Light', icon: '🌟', cooldownMs: 3500, triggersGcd: true,
    kind: 'RAY', power: 17, heal: 25, range: 5, description: 'Light in a straight line (5 tiles): damages an enemy or heals a wounded ally for 25 HP. Passes through healthy allies.',
  },
  // Common
  POTION: {
    id: 'POTION', name: 'Potion', icon: '🧪', cooldownMs: 15000, triggersGcd: false,
    kind: 'HEAL', heal: 40, description: 'Restores 40 HP. Does not trigger the global cooldown.',
  },
};

/** One skill per key (1 to 4). */
export type SkillBar = readonly [SkillId, SkillId, SkillId, SkillId];

export interface ClassDef {
  label: string;
  maxHp: number;
  stats: CombatStats;
  /** Keys 1 to 4. Key 2 is always the answer to a telegraphed hit. */
  skills: SkillBar;
}

// The warrior's and cleric's block is that of a basic shield: once equipment
// exists, it will depend on what they wear (ADR-0023).
export const CLASSES: Record<CharacterClass, ClassDef> = {
  WARRIOR: {
    label: 'Warrior', maxHp: 130, stats: { attack: 12, defense: 4, haste: 0, block: 25 },
    skills: ['HEAVY_STRIKE', 'CHARGE', 'THROWN_AXE', 'POTION'],
  },
  MAGE: {
    label: 'Mage', maxHp: 85, stats: { attack: 20, defense: 1, haste: 15, block: 0 },
    skills: ['ARCANE_TOUCH', 'BLINK', 'ARCANE_BOLT', 'POTION'],
  },
  RANGER: {
    label: 'Ranger', maxHp: 100, stats: { attack: 16, defense: 2, haste: 10, block: 0 },
    skills: ['DAGGER', 'STEP_BACK', 'LONG_SHOT', 'POTION'],
  },
  CLERIC: {
    label: 'Cleric', maxHp: 110, stats: { attack: 9, defense: 3, haste: 5, block: 15 },
    skills: ['MACE', 'BLESSING', 'HOLY_LIGHT', 'POTION'],
  },
};

export interface EnemyDef {
  name: string;
  maxHp: number;
  stats: CombatStats;
  attackPower: number;
  /** Interval between attacks (start to start). */
  attackIntervalMs: number;
  /** Visible windup time before striking (telegraph). */
  windupMs: number;
  moveIntervalMs: number;
  aggroRange: number;
  leashRange: number;
  /**
   * Ranged: fires in a straight line up to this reach (tiles) when the target
   * is aligned and unobstructed. Without it, hits the front tile.
   */
  range?: number;
  /** Gold the party earns for defeating it. */
  gold: number;
  /** End of the log sentence on death ("The ogre ..."). */
  deathText: string;
  /** Short text for the editor. */
  description: string;
}

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  SKELETON: {
    name: 'Skeleton',
    maxHp: 70,
    stats: { attack: 0, defense: 2, haste: 0, block: 0 },
    attackPower: 16,
    attackIntervalMs: 2500,
    windupMs: 900,
    moveIntervalMs: 800,
    aggroRange: 5,
    leashRange: 10,
    gold: 5,
    deathText: 'crumbles into a pile of bones.',
    description: 'Balanced melee fighter.',
  },
  RAT: {
    name: 'Giant Rat',
    maxHp: 28,
    stats: { attack: 0, defense: 0, haste: 0, block: 0 },
    attackPower: 9,
    attackIntervalMs: 1500,
    windupMs: 550,
    moveIntervalMs: 420,
    aggroRange: 6,
    leashRange: 12,
    gold: 1,
    deathText: 'squeals and falls still.',
    description: 'Fast and weak; its bite gives little warning.',
  },
  OGRE: {
    name: 'Ogre',
    maxHp: 170,
    stats: { attack: 10, defense: 5, haste: 0, block: 0 },
    attackPower: 30,
    attackIntervalMs: 3800,
    windupMs: 1400,
    moveIntervalMs: 1150,
    aggroRange: 4,
    leashRange: 8,
    gold: 30,
    deathText: 'collapses with a crash.',
    description: 'Slow and very tough; its club hits hard but you can see it coming.',
  },
  CULTIST: {
    name: 'Acolyte',
    maxHp: 50,
    stats: { attack: 0, defense: 1, haste: 0, block: 0 },
    attackPower: 18,
    attackIntervalMs: 3200,
    windupMs: 1100,
    moveIntervalMs: 900,
    aggroRange: 6,
    leashRange: 11,
    range: 5,
    gold: 12,
    deathText: 'dissolves into a wisp of shadow.',
    description: 'Fires a ray in a straight line (5 tiles). Leave its line or take cover.',
  },
};

/** Effective cooldown of a skill after applying haste. */
export function computeCooldownMs(baseMs: number, haste: number): number {
  return Math.round(baseMs / (1 + Math.max(0, haste) / 100));
}

export function skillCooldownFor(entity: Pick<Entity, 'stats'>, skill: SkillId): number {
  return computeCooldownMs(SKILLS[skill].cooldownMs, entity.stats.haste);
}

/**
 * Damage = power * (1 + attack/100) * variance(0.85..1.15) - defense,
 * minimum 1, multiplied by (1 - mitigation) if there is a block or blessing.
 */
export function computeDamage(params: {
  power: number;
  attack: number;
  defense: number;
  /** Fraction avoided (0 = none). */
  mitigation: number;
  rng: Rng;
}): number {
  const variance = 0.85 + params.rng() * 0.3;
  const raw = params.power * (1 + params.attack / 100) * variance - params.defense;
  return Math.max(1, Math.round(Math.max(1, raw) * (1 - params.mitigation)));
}

/** Does the hit arrive through the tile `target` is facing? (attacks are always in a straight line). */
export function isFrontal(target: Pick<Entity, 'x' | 'y' | 'facing'>, source: { x: number; y: number }): boolean {
  const v = DIR_VECTORS[target.facing];
  const dx = source.x - target.x;
  const dy = source.y - target.y;
  return dx * v.dx + dy * v.dy > 0 && dx * v.dy === 0 && dy * v.dx === 0;
}

/** Passive block: frontal only, with the sheet's chance, up to the cap. */
export function rollBlock(target: Entity, source: { x: number; y: number }, rng: Rng): boolean {
  const chance = Math.min(MAX_BLOCK_CHANCE, target.stats.block);
  return chance > 0 && isFrontal(target, source) && rng() * 100 < chance;
}

export type SkillCheck = { ok: true } | { ok: false; reason: 'DEAD' | 'GCD' | 'COOLDOWN' };

export function canUseSkill(entity: Entity, skill: SkillId, now: number): SkillCheck {
  if (!entity.alive) return { ok: false, reason: 'DEAD' };
  const def = SKILLS[skill];
  if (def.triggersGcd && now < entity.cooldownUntil) return { ok: false, reason: 'GCD' };
  if (now < (entity.skillCooldowns[skill] ?? 0)) return { ok: false, reason: 'COOLDOWN' };
  return { ok: true };
}

/** Sets the cooldowns after a skill is used. */
export function applySkillCooldowns(entity: Entity, skill: SkillId, now: number): void {
  const def = SKILLS[skill];
  entity.skillCooldowns[skill] = now + skillCooldownFor(entity, skill);
  if (def.triggersGcd) {
    entity.cooldownUntil = now + computeCooldownMs(GLOBAL_COOLDOWN_MS, entity.stats.haste);
  }
}

export function isWarded(entity: Entity, now: number): boolean {
  return now < entity.wardUntil;
}

/** Applies damage and returns true if the entity dies. */
export function applyDamage(target: Entity, amount: number): boolean {
  if (!target.alive) return false;
  target.hp = Math.max(0, target.hp - amount);
  if (target.hp === 0) {
    target.alive = false;
    return true;
  }
  return false;
}

export function applyHeal(target: Entity, amount: number): number {
  const before = target.hp;
  target.hp = Math.min(target.maxHp, target.hp + amount);
  return target.hp - before;
}

/** Deterministic generator (mulberry32) for tests and replays. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
