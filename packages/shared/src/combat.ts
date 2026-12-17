// Fórmulas de combate y enfriamientos. Todas puras; el azar se inyecta (rng).
import type { CharacterClass, CombatStats, EnemyType, Entity, SkillId } from './types.js';
import { DIR_VECTORS } from './direction.js';

export type Rng = () => number;

/** Enfriamiento global tras usar cualquier habilidad que lo dispare. */
export const GLOBAL_COOLDOWN_MS = 800;
/** Tiempo mínimo entre pasos de casilla (coincide con la interpolación visual). */
export const MOVE_COOLDOWN_MS = 170;
export const PLAYER_RESPAWN_MS = 4000;

/** Un enemigo interrumpido no vuelve a preparar un golpe hasta pasado este tiempo. */
export const INTERRUPT_MS = 1500;
/** Parte del daño que evita un golpe parado con el escudo. */
export const BLOCK_MITIGATION = 0.7;
/** Tope de la probabilidad de bloqueo (%), venga de donde venga. */
export const MAX_BLOCK_CHANCE = 40;

/**
 * MELEE: golpea la casilla frontal. RAY: proyectil en línea recta.
 * CHARGE: avanza y golpea lo que encuentra. BLINK: salta hacia delante, también
 * por encima de criaturas. RETREAT: retrocede sin girarse. WARD: reduce el daño
 * del grupo cercano. HEAL: cura a quien la usa.
 */
export type SkillKind = 'MELEE' | 'RAY' | 'CHARGE' | 'BLINK' | 'RETREAT' | 'WARD' | 'HEAL';

export interface SkillDef {
  id: SkillId;
  name: string;
  /** Emoji de reserva: el cliente pinta public/skills/<id>.webp encima. */
  icon: string;
  cooldownMs: number;
  /** Las respuestas a un golpe anunciado (tecla 2) y la poción no lo usan. */
  triggersGcd: boolean;
  kind: SkillKind;
  power?: number;
  /** Alcance en casillas: del proyectil, del desplazamiento o de la bendición. */
  range?: number;
  durationMs?: number;
  /** Fracción de daño evitado mientras dura (bendición). */
  mitigation?: number;
  /** PV que cura: a quien la usa (HEAL) o al compañero alcanzado (RAY). */
  heal?: number;
  description: string;
}

export const SKILLS: Record<SkillId, SkillDef> = {
  // Guerrero
  HEAVY_STRIKE: {
    id: 'HEAVY_STRIKE', name: 'Golpe fuerte', icon: '⚔️', cooldownMs: 1500, triggersGcd: true,
    kind: 'MELEE', power: 18, description: 'Golpe lento y contundente a la casilla frontal.',
  },
  CHARGE: {
    id: 'CHARGE', name: 'Embestida', icon: '🐂', cooldownMs: 6000, triggersGcd: false,
    kind: 'CHARGE', power: 10, range: 2, description: 'Avanza hasta 2 casillas y golpea al enemigo que encuentre. Interrumpe el golpe que esté preparando.',
  },
  THROWN_AXE: {
    id: 'THROWN_AXE', name: 'Hacha', icon: '🪓', cooldownMs: 4000, triggersGcd: true,
    kind: 'RAY', power: 16, range: 4, description: 'Hacha arrojadiza en línea recta (4 casillas).',
  },
  // Mago
  ARCANE_TOUCH: {
    id: 'ARCANE_TOUCH', name: 'Toque arcano', icon: '🖐️', cooldownMs: 1300, triggersGcd: true,
    kind: 'MELEE', power: 11, description: 'Descarga débil a la casilla frontal.',
  },
  BLINK: {
    id: 'BLINK', name: 'Salto', icon: '🌀', cooldownMs: 6000, triggersGcd: false,
    kind: 'BLINK', range: 2, description: 'Salta 2 casillas hacia delante, también por encima de un enemigo. No cruza muros, puertas cerradas ni fosos.',
  },
  ARCANE_BOLT: {
    id: 'ARCANE_BOLT', name: 'Rayo arcano', icon: '✨', cooldownMs: 3500, triggersGcd: true,
    kind: 'RAY', power: 26, range: 5, description: 'Rayo potente en línea recta (5 casillas).',
  },
  // Explorador
  DAGGER: {
    id: 'DAGGER', name: 'Daga', icon: '🗡️', cooldownMs: 900, triggersGcd: true,
    kind: 'MELEE', power: 9, description: 'Puñalada rápida a la casilla frontal. Poco eficaz contra enemigos acorazados.',
  },
  STEP_BACK: {
    id: 'STEP_BACK', name: 'Paso atrás', icon: '💨', cooldownMs: 5000, triggersGcd: false,
    kind: 'RETREAT', range: 2, description: 'Retrocede hasta 2 casillas sin dejar de mirar al frente.',
  },
  LONG_SHOT: {
    id: 'LONG_SHOT', name: 'Disparo largo', icon: '🏹', cooldownMs: 3000, triggersGcd: true,
    kind: 'RAY', power: 20, range: 7, description: 'Flecha en línea recta de gran alcance (7 casillas).',
  },
  // Clérigo
  MACE: {
    id: 'MACE', name: 'Maza', icon: '🔨', cooldownMs: 1300, triggersGcd: true,
    kind: 'MELEE', power: 13, description: 'Mazazo a la casilla frontal.',
  },
  BLESSING: {
    id: 'BLESSING', name: 'Bendición', icon: '🕊️', cooldownMs: 8000, triggersGcd: false,
    kind: 'WARD', range: 2, durationMs: 2500, mitigation: 0.6, description: 'Durante 2,5 s, tú y los compañeros a 2 casillas o menos recibís un 60 % menos de daño.',
  },
  HOLY_LIGHT: {
    id: 'HOLY_LIGHT', name: 'Luz sagrada', icon: '🌟', cooldownMs: 3500, triggersGcd: true,
    kind: 'RAY', power: 17, heal: 25, range: 5, description: 'Luz en línea recta (5 casillas): daña a un enemigo o cura 25 PV a un compañero herido. Atraviesa a los compañeros sanos.',
  },
  // Común
  POTION: {
    id: 'POTION', name: 'Poción', icon: '🧪', cooldownMs: 15000, triggersGcd: false,
    kind: 'HEAL', heal: 40, description: 'Restaura 40 PV. No activa el enfriamiento global.',
  },
};

/** Una habilidad por tecla (1 a 4). */
export type SkillBar = readonly [SkillId, SkillId, SkillId, SkillId];

export interface ClassDef {
  label: string;
  maxHp: number;
  stats: CombatStats;
  /** Teclas 1 a 4. La 2 es siempre la respuesta a un golpe anunciado. */
  skills: SkillBar;
}

// El bloqueo del guerrero y del clérigo es el de un escudo básico: cuando haya
// equipo, dependerá del que lleven puesto (ADR-0023).
export const CLASSES: Record<CharacterClass, ClassDef> = {
  WARRIOR: {
    label: 'Guerrero', maxHp: 130, stats: { attack: 12, defense: 4, haste: 0, block: 25 },
    skills: ['HEAVY_STRIKE', 'CHARGE', 'THROWN_AXE', 'POTION'],
  },
  MAGE: {
    label: 'Mago', maxHp: 85, stats: { attack: 20, defense: 1, haste: 15, block: 0 },
    skills: ['ARCANE_TOUCH', 'BLINK', 'ARCANE_BOLT', 'POTION'],
  },
  RANGER: {
    label: 'Explorador', maxHp: 100, stats: { attack: 16, defense: 2, haste: 10, block: 0 },
    skills: ['DAGGER', 'STEP_BACK', 'LONG_SHOT', 'POTION'],
  },
  CLERIC: {
    label: 'Clérigo', maxHp: 110, stats: { attack: 9, defense: 3, haste: 5, block: 15 },
    skills: ['MACE', 'BLESSING', 'HOLY_LIGHT', 'POTION'],
  },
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
    stats: { attack: 0, defense: 2, haste: 0, block: 0 },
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
    stats: { attack: 0, defense: 0, haste: 0, block: 0 },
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
    stats: { attack: 10, defense: 5, haste: 0, block: 0 },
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
    stats: { attack: 0, defense: 1, haste: 0, block: 0 },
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
 * mínimo 1, multiplicado por (1 - mitigación) si hay bloqueo o bendición.
 */
export function computeDamage(params: {
  power: number;
  attack: number;
  defense: number;
  /** Fracción evitada (0 = nada). */
  mitigation: number;
  rng: Rng;
}): number {
  const variance = 0.85 + params.rng() * 0.3;
  const raw = params.power * (1 + params.attack / 100) * variance - params.defense;
  return Math.max(1, Math.round(Math.max(1, raw) * (1 - params.mitigation)));
}

/** ¿Llega el golpe por la casilla hacia la que mira `target`? (los ataques son siempre en línea recta). */
export function isFrontal(target: Pick<Entity, 'x' | 'y' | 'facing'>, source: { x: number; y: number }): boolean {
  const v = DIR_VECTORS[target.facing];
  const dx = source.x - target.x;
  const dy = source.y - target.y;
  return dx * v.dx + dy * v.dy > 0 && dx * v.dy === 0 && dy * v.dx === 0;
}

/** Bloqueo pasivo: solo de frente y con la probabilidad de la ficha, hasta el tope. */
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

/** Marca los enfriamientos tras usar una habilidad. */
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
