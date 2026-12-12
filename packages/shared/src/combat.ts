// Fórmulas de combate y enfriamientos. Todas puras; el azar se inyecta (rng).
import type { CharacterClass, CombatStats, EnemyType, Entity, SkillId } from './types.js';

export type Rng = () => number;

/** Enfriamiento global tras usar cualquier habilidad que lo dispare. */
export const GLOBAL_COOLDOWN_MS = 800;
/** Tiempo mínimo entre pasos de casilla (coincide con la interpolación visual). */
export const MOVE_COOLDOWN_MS = 170;
export const PLAYER_RESPAWN_MS = 4000;

export interface SkillDef {
  id: SkillId;
  name: string;
  hotkey: string;
  icon: string;
  cooldownMs: number;
  triggersGcd: boolean;
  kind: 'MELEE' | 'SPELL' | 'BUFF' | 'HEAL';
  power?: number;
  range?: number;
  durationMs?: number;
  /** Fracción de daño evitado mientras dura (bloqueo). */
  mitigation?: number;
  heal?: number;
  description: string;
}

export const SKILLS: Record<SkillId, SkillDef> = {
  STRIKE: {
    id: 'STRIKE', name: 'Golpe', hotkey: '1', icon: '⚔️', cooldownMs: 1200, triggersGcd: true,
    kind: 'MELEE', power: 14, range: 1, description: 'Ataque cuerpo a cuerpo a la casilla frontal.',
  },
  BLOCK: {
    id: 'BLOCK', name: 'Bloqueo', hotkey: '2', icon: '🛡️', cooldownMs: 6000, triggersGcd: true,
    kind: 'BUFF', durationMs: 2000, mitigation: 0.7, description: 'Reduce un 70% el daño recibido durante 2 s.',
  },
  BOLT: {
    id: 'BOLT', name: 'Hechizo', hotkey: '3', icon: '✨', cooldownMs: 3500, triggersGcd: true,
    kind: 'SPELL', power: 20, range: 5, description: 'Proyectil en línea recta (5 casillas).',
  },
  POTION: {
    id: 'POTION', name: 'Poción', hotkey: '4', icon: '🧪', cooldownMs: 15000, triggersGcd: false,
    kind: 'HEAL', heal: 40, description: 'Restaura 40 PV. No activa el enfriamiento global.',
  },
};

export const SKILL_ORDER: SkillId[] = ['STRIKE', 'BLOCK', 'BOLT', 'POTION'];

export interface ClassDef {
  label: string;
  maxHp: number;
  stats: CombatStats;
  /** Nombre del ataque a distancia en la barra de habilidades. */
  boltName: string;
}

export const CLASSES: Record<CharacterClass, ClassDef> = {
  WARRIOR: { label: 'Guerrero', maxHp: 130, stats: { attack: 12, defense: 4, haste: 0 }, boltName: 'Hacha arrojadiza' },
  MAGE: { label: 'Mago', maxHp: 85, stats: { attack: 20, defense: 1, haste: 15 }, boltName: 'Rayo arcano' },
  RANGER: { label: 'Explorador', maxHp: 100, stats: { attack: 16, defense: 2, haste: 10 }, boltName: 'Disparo' },
  CLERIC: { label: 'Clérigo', maxHp: 110, stats: { attack: 9, defense: 3, haste: 5 }, boltName: 'Luz sagrada' },
};

export interface EnemyDef {
  name: string;
  maxHp: number;
  stats: CombatStats;
  attackPower: number;
  /** Intervalo entre ataques (inicio a inicio). */
  attackIntervalMs: number;
  /** Tiempo de preparación visible antes de golpear (telegraph). */
  windupMs: number;
  moveIntervalMs: number;
  aggroRange: number;
  leashRange: number;
  /**
   * A distancia: dispara en línea recta hasta este alcance (casillas) cuando
   * tiene al objetivo alineado y sin obstáculos. Sin él, golpea la casilla frontal.
   */
  range?: number;
  /** Oro que gana el grupo al derrotarlo. */
  gold: number;
  /** Final de la frase del registro al morir ("El ogro ..."). */
  deathText: string;
  /** Texto corto para el editor. */
  description: string;
}

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  SKELETON: {
    name: 'Esqueleto',
    maxHp: 70,
    stats: { attack: 0, defense: 2, haste: 0 },
    attackPower: 16,
    attackIntervalMs: 2500,
    windupMs: 900,
    moveIntervalMs: 800,
    aggroRange: 5,
    leashRange: 10,
    gold: 5,
    deathText: 'se desmorona en un montón de huesos.',
    description: 'Cuerpo a cuerpo equilibrado.',
  },
  RAT: {
    name: 'Rata gigante',
    maxHp: 28,
    stats: { attack: 0, defense: 0, haste: 0 },
    attackPower: 9,
    attackIntervalMs: 1500,
    windupMs: 550,
    moveIntervalMs: 420,
    aggroRange: 6,
    leashRange: 12,
    gold: 1,
    deathText: 'chilla y se queda inmóvil.',
    description: 'Rápida y débil; su mordisco avisa con poco tiempo.',
  },
  OGRE: {
    name: 'Ogro',
    maxHp: 170,
    stats: { attack: 10, defense: 5, haste: 0 },
    attackPower: 30,
    attackIntervalMs: 3800,
    windupMs: 1400,
    moveIntervalMs: 1150,
    aggroRange: 4,
    leashRange: 8,
    gold: 30,
    deathText: 'se desploma con un estruendo.',
    description: 'Lento y muy resistente; su garrotazo duele pero se ve venir.',
  },
  CULTIST: {
    name: 'Acólito',
    maxHp: 50,
    stats: { attack: 0, defense: 1, haste: 0 },
    attackPower: 18,
    attackIntervalMs: 3200,
    windupMs: 1100,
    moveIntervalMs: 900,
    aggroRange: 6,
    leashRange: 11,
    range: 5,
    gold: 12,
    deathText: 'se deshace en un jirón de sombras.',
    description: 'Lanza un rayo en línea recta (5 casillas). Sal de su línea o cúbrete.',
  },
};

/** Enfriamiento efectivo de una habilidad aplicando celeridad (haste). */
export function computeCooldownMs(baseMs: number, haste: number): number {
  return Math.round(baseMs / (1 + Math.max(0, haste) / 100));
}

export function skillCooldownFor(entity: Pick<Entity, 'stats'>, skill: SkillId): number {
  return computeCooldownMs(SKILLS[skill].cooldownMs, entity.stats.haste);
}

/**
 * Daño = potencia * (1 + ataque/100) * variación(0.85..1.15) - defensa,
 * mínimo 1, multiplicado por (1 - mitigación) si el objetivo bloquea.
 */
export function computeDamage(params: {
  power: number;
  attack: number;
  defense: number;
  blocking: boolean;
  mitigation?: number;
  rng: Rng;
}): number {
  const variance = 0.85 + params.rng() * 0.3;
  const raw = params.power * (1 + params.attack / 100) * variance - params.defense;
  const base = Math.max(1, raw);
  const mitigated = params.blocking ? base * (1 - (params.mitigation ?? SKILLS.BLOCK.mitigation ?? 0.7)) : base;
  return Math.max(1, Math.round(mitigated));
}

export type SkillCheck = { ok: true } | { ok: false; reason: 'DEAD' | 'GCD' | 'COOLDOWN' };

export function canUseSkill(entity: Entity, skill: SkillId, now: number): SkillCheck {
  if (!entity.alive) return { ok: false, reason: 'DEAD' };
  const def = SKILLS[skill];
  if (def.triggersGcd && now < entity.cooldownUntil) return { ok: false, reason: 'GCD' };
  if (now < (entity.skillCooldowns[skill] ?? 0)) return { ok: false, reason: 'COOLDOWN' };
  return { ok: true };
}

/** Marca los enfriamientos tras usar una habilidad. */
export function applySkillCooldowns(entity: Entity, skill: SkillId, now: number): void {
  const def = SKILLS[skill];
  entity.skillCooldowns[skill] = now + skillCooldownFor(entity, skill);
  if (def.triggersGcd) {
    entity.cooldownUntil = now + computeCooldownMs(GLOBAL_COOLDOWN_MS, entity.stats.haste);
  }
}

export function isBlocking(entity: Entity, now: number): boolean {
  return now < entity.blockUntil;
}

/** Aplica daño y devuelve true si la entidad muere. */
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

/** Generador determinista (mulberry32) para tests y repeticiones. */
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
