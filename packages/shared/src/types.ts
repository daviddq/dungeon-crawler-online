// ============================================================================
// Tipos centrales del juego. Puros: sin DOM ni Node.
// ============================================================================

/** Orientación cardinal. N = -y, E = +x, S = +y, W = -x. */
export type Direction = 'N' | 'E' | 'S' | 'W';
export const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

/** Movimiento relativo a la orientación actual. */
export type MoveDirection = 'FORWARD' | 'BACKWARD' | 'STRAFE_LEFT' | 'STRAFE_RIGHT';
export type TurnDirection = 'LEFT' | 'RIGHT';

export type CharacterClass = 'WARRIOR' | 'MAGE' | 'RANGER' | 'CLERIC';
export type Biome = 'MOUNTAIN' | 'FOREST' | 'SNOW' | 'VOLCANIC' | 'COAST';
export type WorldTileType = 'EMPTY' | 'OFFICIAL_DUNGEON' | 'PLAYER_PLOT';

// ----------------------------------------------------------------------------
// Casillas
// ----------------------------------------------------------------------------
export type TileType = 'WALL' | 'FLOOR' | 'PIT';
export type TrapType = 'SPIKES';
export type PlateMode = 'HOLD' | 'LATCH';

export interface WallProps {
  hasTorch?: boolean;
  /** Cara de la pared (dirección hacia la casilla de suelo) donde está la antorcha. */
  torchFace?: Direction;
  /** Palanca montada en esta pared. */
  leverId?: string;
  leverFace?: Direction;
  /** Id de la puerta/objetivo que acciona la palanca. */
  targetId?: string;
}

export interface FloorProps {
  plateId?: string;
  plateMode?: PlateMode;
  /** Id del objetivo que acciona la placa. */
  targetId?: string;
  trapType?: TrapType;
  isExit?: boolean;
}

export interface Door {
  id: string;
  x: number;
  y: number;
  isOpen: boolean;
  /**
   * Ids de disparadores (palancas / placas) que deben estar TODOS activos para
   * que la puerta se abra. Vacío o ausente = puerta manual (se abre con F).
   */
  lockedBy?: string[];
  kind: 'DOOR' | 'PORTCULLIS';
}

export interface Tile {
  x: number;
  y: number;
  type: TileType;
  wall?: WallProps;
  floor?: FloorProps;
  door?: Door;
}

// ----------------------------------------------------------------------------
// Datos serializados del mapa (lo que se guarda en dungeons.map_data JSONB)
// ----------------------------------------------------------------------------
export interface DungeonMapData {
  version: 1;
  name: string;
  width: number;
  height: number;
  /** Una cadena por fila: '#' muro, '.' suelo, 'O' foso. */
  rows: string[];
  spawn: { x: number; y: number; facing: Direction };
  torches?: { x: number; y: number; face: Direction }[];
  levers?: { id: string; x: number; y: number; face: Direction; targetId: string }[];
  plates?: { id: string; x: number; y: number; targetId: string; mode?: PlateMode }[];
  doors?: { id: string; x: number; y: number; kind?: Door['kind']; isOpen?: boolean; lockedBy?: string[] }[];
  traps?: { x: number; y: number; type: TrapType }[];
  exit?: { x: number; y: number };
  enemies?: { id: string; type: EnemyType; x: number; y: number; facing: Direction }[];
}

/** Mapa parseado y listo para simular (mutable: puertas). */
export interface DungeonMap {
  name: string;
  width: number;
  height: number;
  tiles: Tile[][]; // tiles[y][x]
  doors: Map<string, Door>;
  spawn: { x: number; y: number; facing: Direction };
  exit: { x: number; y: number } | null;
  /** Ids de todas las placas (para el HUD de puzles). */
  plateIds: string[];
  leverIds: string[];
}

// ----------------------------------------------------------------------------
// Entidades
// ----------------------------------------------------------------------------
export type EntityKind = 'PLAYER' | 'ENEMY';
export type EnemyType = 'SKELETON';
export type SkillId = 'STRIKE' | 'BLOCK' | 'BOLT' | 'POTION';

export interface CombatStats {
  attack: number;
  defense: number;
  /** % de reducción de enfriamientos (0 = nada). */
  haste: number;
}

export interface EnemyAI {
  state: 'IDLE' | 'CHASE' | 'WINDUP';
  targetId: string | null;
  aggroRange: number;
  leashRange: number;
  nextMoveAt: number;
  nextAttackAt: number;
  /** Momento del golpe (si está preparando un ataque). */
  windupUntil: number;
  windupStartedAt: number;
}

export interface Entity {
  id: string;
  kind: EntityKind;
  name: string;
  x: number;
  y: number;
  facing: Direction;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Enfriamiento global (GCD), timestamp en ms. */
  cooldownUntil: number;
  /** Enfriamiento por habilidad (timestamp en ms). */
  skillCooldowns: Partial<Record<SkillId, number>>;
  /** No puede volver a moverse antes de este instante (ms). */
  moveReadyAt: number;
  blockUntil: number;
  stats: CombatStats;
  characterClass?: CharacterClass;
  enemyType?: EnemyType;
  ai?: EnemyAI;
  /** Jugadores muertos: instante de reaparición. */
  respawnAt?: number;
}

// ----------------------------------------------------------------------------
// Estado y eventos
// ----------------------------------------------------------------------------
export interface GameSnapshot {
  tick: number;
  /** Reloj de la simulación (ms) en el momento del snapshot. */
  now: number;
  entities: Entity[];
  doors: Record<string, boolean>;
  triggers: Record<string, boolean>;
  clearedBy: string[];
}

export type LogTone = 'info' | 'combat' | 'warn' | 'success' | 'system';

export type GameEvent =
  | { type: 'LOG'; text: string; tone: LogTone; onlyFor?: string }
  | { type: 'CHAT'; fromId: string; name: string; text: string }
  | { type: 'DAMAGE'; targetId: string; sourceId?: string; amount: number; blocked: boolean; cause: 'MELEE' | 'SPELL' | 'TRAP' }
  | { type: 'HEAL'; targetId: string; amount: number }
  | { type: 'SKILL_USED'; sourceId: string; skill: SkillId; targetId?: string; toX: number; toY: number }
  | { type: 'WINDUP'; sourceId: string; until: number; x: number; y: number }
  | { type: 'MISS'; sourceId: string; x: number; y: number }
  | { type: 'DEATH'; entityId: string }
  | { type: 'RESPAWN'; entityId: string }
  | { type: 'TRIGGER'; id: string; active: boolean }
  | { type: 'DOOR'; id: string; isOpen: boolean }
  | { type: 'BUMP'; entityId: string; reason: MoveBlockReason }
  | { type: 'CLEARED'; playerId: string };

export type MoveBlockReason = 'OUT_OF_BOUNDS' | 'WALL' | 'PIT' | 'DOOR_CLOSED' | 'OCCUPIED' | 'COOLDOWN' | 'DEAD';
