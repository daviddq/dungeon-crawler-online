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
/** Quién puede hundir una placa: cualquier criatura, solo jugadores o solo enemigos. */
export type PlateFilter = 'ANY' | 'PLAYERS' | 'ENEMIES';
export const PLATE_FILTERS: readonly PlateFilter[] = ['ANY', 'PLAYERS', 'ENEMIES'];
/** Colores de llave: cada llave abre una puerta con cerradura del mismo color. */
export type KeyColor = 'RED' | 'BLUE' | 'GREEN' | 'GOLD';
export const KEY_COLORS: readonly KeyColor[] = ['RED', 'BLUE', 'GREEN', 'GOLD'];
/** Objetos sueltos que se recogen al pisarlos. */
export type ItemType = 'GOLD' | 'POTION' | 'KEY';
export const ITEM_TYPES: readonly ItemType[] = ['GOLD', 'POTION', 'KEY'];
/** Cómo combina una puerta sus condiciones: todas (ALL) o cualquiera (ANY). */
export type DoorLogic = 'ALL' | 'ANY';
/**
 * DOOR: hoja de madera (tapa la vista). PORTCULLIS: reja (deja ver).
 * WALL: muro móvil; parece un muro y solo lo mueven sus disparadores.
 */
export type DoorKind = 'DOOR' | 'PORTCULLIS' | 'WALL';
export const DOOR_KINDS: readonly DoorKind[] = ['DOOR', 'PORTCULLIS', 'WALL'];
/** Lo que tarda un muro móvil en retroceder y hundirse; mientras, sigue bloqueando el paso. */
export const MOVING_WALL_MS = 2600;

export interface WallProps {
  hasTorch?: boolean;
  /** Cara de la pared (dirección hacia la casilla de suelo) donde está la antorcha. */
  torchFace?: Direction;
  /** Palanca montada en esta pared. */
  leverId?: string;
  leverFace?: Direction;
  /** Id de la puerta/objetivo que acciona la palanca. */
  targetId?: string;
  /** Segundos tras los que la palanca vuelve sola a su sitio. */
  leverTimer?: number;
}

export interface FloorProps {
  plateId?: string;
  plateMode?: PlateMode;
  /** Quién hunde la placa (por defecto, cualquiera). */
  plateBy?: PlateFilter;
  /** Id del objetivo que acciona la placa. */
  targetId?: string;
  trapType?: TrapType;
  isExit?: boolean;
  /** Segundos que una placa HOLD sigue activa después de soltarla. */
  plateTimer?: number;
  /** Cofre (bloquea el paso; se abre con F). */
  chestId?: string;
  /** Objeto suelto (se recoge al pisarlo). */
  itemId?: string;
}

export interface Chest {
  id: string;
  x: number;
  y: number;
  facing: Direction;
  gold: number;
  key?: KeyColor;
  potion: boolean;
}

export interface Item {
  id: string;
  x: number;
  y: number;
  type: ItemType;
  /** Oro del montón (GOLD). */
  amount: number;
  /** Color de la llave (KEY). */
  key?: KeyColor;
}

export interface Door {
  id: string;
  x: number;
  y: number;
  isOpen: boolean;
  /**
   * Condiciones de apertura: ids de disparadores (palancas / placas). Un id con
   * "!" delante exige que ese disparador esté INACTIVO (puertas que empiezan
   * abiertas y se cierran al pisar una placa, combinaciones de palancas...).
   * Vacío o ausente = puerta manual (se abre con F).
   */
  lockedBy?: string[];
  /** ALL (por defecto): todas las condiciones; ANY: basta una. */
  logic?: DoorLogic;
  /** Cerradura: necesita una llave de este color (que se gasta). */
  key?: KeyColor;
  /** La cerradura ya se abrió con su llave: desde entonces es manual. */
  unlocked?: boolean;
  kind: DoorKind;
  /** Muro móvil: dirección hacia la que retrocede al abrirse. */
  slide?: Direction;
  /** Muro móvil abriéndose: hasta este instante (ms) sigue bloqueando el paso y la vista. */
  movingUntil?: number;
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
  /** `timer`: segundos tras los que vuelve sola a su sitio (palanca temporizada). */
  levers?: { id: string; x: number; y: number; face: Direction; targetId: string; timer?: number }[];
  /** `timer` (solo HOLD): segundos que sigue activa tras soltarla. `by`: quién la hunde (por defecto ANY). */
  plates?: { id: string; x: number; y: number; targetId: string; mode?: PlateMode; timer?: number; by?: PlateFilter }[];
  /**
   * `isOpen`: estado inicial de una puerta manual (las enlazadas lo calculan).
   * `lockedBy` admite "!id" (disparador inactivo). `key`: cerradura de color.
   */
  doors?: {
    id: string;
    x: number;
    y: number;
    kind?: Door['kind'];
    isOpen?: boolean;
    lockedBy?: string[];
    logic?: DoorLogic;
    key?: KeyColor;
    /** Solo muros móviles: hacia dónde retroceden. Por defecto, lejos de su primer vecino abierto. */
    slide?: Direction;
  }[];
  traps?: { x: number; y: number; type: TrapType }[];
  exit?: { x: number; y: number };
  enemies?: { id: string; type: EnemyType; x: number; y: number; facing: Direction }[];
  /** Cofres: bloquean la casilla y se abren con F. */
  chests?: { id: string; x: number; y: number; facing: Direction; gold?: number; key?: KeyColor; potion?: boolean }[];
  /** Objetos sueltos: se recogen al pisarlos. */
  items?: { id: string; x: number; y: number; type: ItemType; amount?: number; key?: KeyColor }[];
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
  chests: Map<string, Chest>;
  items: Map<string, Item>;
}

// ----------------------------------------------------------------------------
// Entidades
// ----------------------------------------------------------------------------
export type EntityKind = 'PLAYER' | 'ENEMY';
export type EnemyType = 'SKELETON' | 'RAT' | 'OGRE' | 'CULTIST';
export const ENEMY_TYPES: readonly EnemyType[] = ['SKELETON', 'RAT', 'OGRE', 'CULTIST'];
/** Habilidades: tres propias de cada clase y la poción común (ver SKILLS y CLASSES). */
export const SKILL_IDS = [
  'HEAVY_STRIKE', 'CHARGE', 'THROWN_AXE',
  'ARCANE_TOUCH', 'BLINK', 'ARCANE_BOLT',
  'DAGGER', 'STEP_BACK', 'LONG_SHOT',
  'MACE', 'BLESSING', 'HOLY_LIGHT',
  'POTION',
] as const;
export type SkillId = (typeof SKILL_IDS)[number];

export interface CombatStats {
  attack: number;
  defense: number;
  /** % de reducción de enfriamientos (0 = nada). */
  haste: number;
  /** % de probabilidad de parar con el escudo un golpe que llega de frente. */
  block: number;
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
  /** Bendecido (daño reducido) hasta este instante (ms). */
  wardUntil: number;
  stats: CombatStats;
  characterClass?: CharacterClass;
  enemyType?: EnemyType;
  ai?: EnemyAI;
  /** Jugadores muertos: instante de reaparición. */
  respawnAt?: number;
  /** Jugador sin conexión que el servidor guarda por si vuelve: los enemigos lo ignoran. */
  away?: boolean;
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
  /** Disparadores temporizados: instante (reloj de la simulación) en que se desactivan. */
  timers: Record<string, number>;
  /** Cofres abiertos, objetos recogidos y cerraduras abiertas (ids). */
  used: string[];
  /** Botín común del grupo. */
  loot: Loot;
  clearedBy: string[];
}

export interface Loot {
  gold: number;
  keys: Partial<Record<KeyColor, number>>;
}

export type LogTone = 'info' | 'combat' | 'warn' | 'success' | 'system';

export type GameEvent =
  | { type: 'LOG'; text: string; tone: LogTone; onlyFor?: string }
  | { type: 'CHAT'; fromId: string; name: string; text: string }
  | { type: 'DAMAGE'; targetId: string; sourceId?: string; amount: number; blocked: boolean; warded?: true; cause: 'MELEE' | 'SPELL' | 'TRAP' }
  /** `sourceId`: quién cura (luz sagrada); sin él, una poción. */
  | { type: 'HEAL'; targetId: string; sourceId?: string; amount: number }
  | { type: 'SKILL_USED'; sourceId: string; skill: SkillId; targetId?: string; toX: number; toY: number }
  | { type: 'WINDUP'; sourceId: string; until: number; x: number; y: number }
  /** Una embestida corta el golpe que preparaba un enemigo. */
  | { type: 'INTERRUPT'; sourceId: string; targetId: string }
  | { type: 'MISS'; sourceId: string; x: number; y: number }
  /** Proyectil enemigo (acólito): de la casilla de origen a la de impacto. */
  | { type: 'PROJECTILE'; sourceId: string; fromX: number; fromY: number; toX: number; toY: number; targetId?: string }
  /** Botín: cofre abierto u objeto recogido (para efectos visuales y el registro). */
  | { type: 'LOOT'; playerId: string; sourceId: string; gold: number; key?: KeyColor; potion?: number }
  | { type: 'UNLOCK'; doorId: string; key: KeyColor; playerId: string }
  | { type: 'DEATH'; entityId: string }
  | { type: 'RESPAWN'; entityId: string }
  | { type: 'TRIGGER'; id: string; active: boolean }
  | { type: 'DOOR'; id: string; isOpen: boolean }
  | { type: 'BUMP'; entityId: string; reason: MoveBlockReason }
  | { type: 'CLEARED'; playerId: string };

export type MoveBlockReason = 'OUT_OF_BOUNDS' | 'WALL' | 'PIT' | 'DOOR_CLOSED' | 'OBJECT' | 'OCCUPIED' | 'COOLDOWN' | 'DEAD';
