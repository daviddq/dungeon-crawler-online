// ============================================================================
// Core game types. Pure: no DOM, no Node.
// ============================================================================

/** Cardinal orientation. N = -y, E = +x, S = +y, W = -x. */
export type Direction = 'N' | 'E' | 'S' | 'W';
export const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

/** Movement relative to the current orientation. */
export type MoveDirection = 'FORWARD' | 'BACKWARD' | 'STRAFE_LEFT' | 'STRAFE_RIGHT';
export type TurnDirection = 'LEFT' | 'RIGHT';

export type CharacterClass = 'WARRIOR' | 'MAGE' | 'RANGER' | 'CLERIC';
export type Biome = 'MOUNTAIN' | 'FOREST' | 'SNOW' | 'VOLCANIC' | 'COAST';
export type WorldTileType = 'EMPTY' | 'OFFICIAL_DUNGEON' | 'PLAYER_PLOT';

// ----------------------------------------------------------------------------
// Tiles
// ----------------------------------------------------------------------------
export type TileType = 'WALL' | 'FLOOR' | 'PIT';
export type TrapType = 'SPIKES';
export type PlateMode = 'HOLD' | 'LATCH';
/** Who can press a plate: any creature, players only or enemies only. */
export type PlateFilter = 'ANY' | 'PLAYERS' | 'ENEMIES';
export const PLATE_FILTERS: readonly PlateFilter[] = ['ANY', 'PLAYERS', 'ENEMIES'];
/** Key colors: each key opens a locked door of the same color. */
export type KeyColor = 'RED' | 'BLUE' | 'GREEN' | 'GOLD';
export const KEY_COLORS: readonly KeyColor[] = ['RED', 'BLUE', 'GREEN', 'GOLD'];
/** Loose items that are picked up by stepping on them. */
export type ItemType = 'GOLD' | 'POTION' | 'KEY';
export const ITEM_TYPES: readonly ItemType[] = ['GOLD', 'POTION', 'KEY'];
/** How a door combines its conditions: all (ALL) or any (ANY). */
export type DoorLogic = 'ALL' | 'ANY';
/**
 * DOOR: wooden leaf (blocks the view). PORTCULLIS: portcullis (see-through).
 * WALL: moving wall; looks like a wall and only its triggers move it.
 */
export type DoorKind = 'DOOR' | 'PORTCULLIS' | 'WALL';
export const DOOR_KINDS: readonly DoorKind[] = ['DOOR', 'PORTCULLIS', 'WALL'];
/** How long a moving wall takes to recede and sink; meanwhile it keeps blocking the way. */
export const MOVING_WALL_MS = 2600;

export interface WallProps {
  hasTorch?: boolean;
  /** Face of the wall (direction toward the floor tile) where the torch is. */
  torchFace?: Direction;
  /** Lever mounted on this wall. */
  leverId?: string;
  leverFace?: Direction;
  /** Id of the door/target the lever operates. */
  targetId?: string;
  /** Seconds after which the lever returns to its place by itself. */
  leverTimer?: number;
}

export interface FloorProps {
  plateId?: string;
  plateMode?: PlateMode;
  /** Who presses the plate (any by default). */
  plateBy?: PlateFilter;
  /** Id of the target the plate operates. */
  targetId?: string;
  trapType?: TrapType;
  isExit?: boolean;
  /** Seconds a HOLD plate stays active after being released. */
  plateTimer?: number;
  /** Chest (blocks the way; opened with F). */
  chestId?: string;
  /** Loose item (picked up by stepping on it). */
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
  /** Gold in the pile (GOLD). */
  amount: number;
  /** Key color (KEY). */
  key?: KeyColor;
}

export interface Door {
  id: string;
  x: number;
  y: number;
  isOpen: boolean;
  /**
   * Opening conditions: trigger ids (levers / plates). An id prefixed with
   * "!" requires that trigger to be INACTIVE (doors that start open and close
   * when a plate is stepped on, lever combinations...).
   * Empty or absent = manual door (opened with F).
   */
  lockedBy?: string[];
  /** ALL (default): every condition; ANY: one is enough. */
  logic?: DoorLogic;
  /** Lock: needs a key of this color (which is consumed). */
  key?: KeyColor;
  /** The lock has been opened with its key: from then on it is manual. */
  unlocked?: boolean;
  kind: DoorKind;
  /** Moving wall: direction it recedes toward when opening. */
  slide?: Direction;
  /** Moving wall opening: until this instant (ms) it keeps blocking the way and the view. */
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
// Serialized map data (what is stored in dungeons.map_data JSONB)
// ----------------------------------------------------------------------------
export interface DungeonMapData {
  version: 1;
  name: string;
  width: number;
  height: number;
  /** One string per row: '#' wall, '.' floor, 'O' pit. */
  rows: string[];
  spawn: { x: number; y: number; facing: Direction };
  torches?: { x: number; y: number; face: Direction }[];
  /** `timer`: seconds after which it returns to its place by itself (timed lever). */
  levers?: { id: string; x: number; y: number; face: Direction; targetId: string; timer?: number }[];
  /** `timer` (HOLD only): seconds it stays active after being released. `by`: who presses it (ANY by default). */
  plates?: { id: string; x: number; y: number; targetId: string; mode?: PlateMode; timer?: number; by?: PlateFilter }[];
  /**
   * `isOpen`: initial state of a manual door (linked ones compute it).
   * `lockedBy` accepts "!id" (inactive trigger). `key`: colored lock.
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
    /** Moving walls only: where they recede to. By default, away from their first open neighbor. */
    slide?: Direction;
  }[];
  traps?: { x: number; y: number; type: TrapType }[];
  exit?: { x: number; y: number };
  enemies?: { id: string; type: EnemyType; x: number; y: number; facing: Direction }[];
  /** Chests: block the tile and are opened with F. */
  chests?: { id: string; x: number; y: number; facing: Direction; gold?: number; key?: KeyColor; potion?: boolean }[];
  /** Loose items: picked up by stepping on them. */
  items?: { id: string; x: number; y: number; type: ItemType; amount?: number; key?: KeyColor }[];
}

/** Parsed map, ready to simulate (mutable: doors). */
export interface DungeonMap {
  name: string;
  width: number;
  height: number;
  tiles: Tile[][]; // tiles[y][x]
  doors: Map<string, Door>;
  spawn: { x: number; y: number; facing: Direction };
  exit: { x: number; y: number } | null;
  /** Ids of every plate (for the puzzle HUD). */
  plateIds: string[];
  leverIds: string[];
  chests: Map<string, Chest>;
  items: Map<string, Item>;
}

// ----------------------------------------------------------------------------
// Entities
// ----------------------------------------------------------------------------
export type EntityKind = 'PLAYER' | 'ENEMY';
export type EnemyType = 'SKELETON' | 'RAT' | 'OGRE' | 'CULTIST';
export const ENEMY_TYPES: readonly EnemyType[] = ['SKELETON', 'RAT', 'OGRE', 'CULTIST'];
/** Skills: three per class plus the shared potion (see SKILLS and CLASSES). */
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
  /** % cooldown reduction (0 = none). */
  haste: number;
  /** % chance to stop a frontal hit with the shield. */
  block: number;
}

export interface EnemyAI {
  state: 'IDLE' | 'CHASE' | 'WINDUP';
  targetId: string | null;
  aggroRange: number;
  leashRange: number;
  nextMoveAt: number;
  nextAttackAt: number;
  /** Moment of the strike (if winding up an attack). */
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
  /** Global cooldown (GCD), timestamp in ms. */
  cooldownUntil: number;
  /** Per-skill cooldown (timestamp in ms). */
  skillCooldowns: Partial<Record<SkillId, number>>;
  /** Cannot move again before this instant (ms). */
  moveReadyAt: number;
  /** Blessed (reduced damage) until this instant (ms). */
  wardUntil: number;
  stats: CombatStats;
  characterClass?: CharacterClass;
  enemyType?: EnemyType;
  ai?: EnemyAI;
  /** Dead players: respawn instant. */
  respawnAt?: number;
  /** Disconnected player the server keeps in case they return: enemies ignore them. */
  away?: boolean;
}

// ----------------------------------------------------------------------------
// State and events
// ----------------------------------------------------------------------------
export interface GameSnapshot {
  tick: number;
  /** Simulation clock (ms) at the time of the snapshot. */
  now: number;
  entities: Entity[];
  doors: Record<string, boolean>;
  triggers: Record<string, boolean>;
  /** Timed triggers: instant (simulation clock) at which they deactivate. */
  timers: Record<string, number>;
  /** Opened chests, picked-up items and opened locks (ids). */
  used: string[];
  /** The party's shared loot. */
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
  /** `sourceId`: who heals (holy light); without it, a potion. */
  | { type: 'HEAL'; targetId: string; sourceId?: string; amount: number }
  | { type: 'SKILL_USED'; sourceId: string; skill: SkillId; targetId?: string; toX: number; toY: number }
  | { type: 'WINDUP'; sourceId: string; until: number; x: number; y: number }
  /** A charge cuts off the strike an enemy was winding up. */
  | { type: 'INTERRUPT'; sourceId: string; targetId: string }
  | { type: 'MISS'; sourceId: string; x: number; y: number }
  /** Enemy projectile (acolyte): from the origin tile to the impact tile. */
  | { type: 'PROJECTILE'; sourceId: string; fromX: number; fromY: number; toX: number; toY: number; targetId?: string }
  /** Loot: chest opened or item picked up (for visual effects and the log). */
  | { type: 'LOOT'; playerId: string; sourceId: string; gold: number; key?: KeyColor; potion?: number }
  | { type: 'UNLOCK'; doorId: string; key: KeyColor; playerId: string }
  | { type: 'DEATH'; entityId: string }
  | { type: 'RESPAWN'; entityId: string }
  | { type: 'TRIGGER'; id: string; active: boolean }
  | { type: 'DOOR'; id: string; isOpen: boolean }
  | { type: 'BUMP'; entityId: string; reason: MoveBlockReason }
  | { type: 'CLEARED'; playerId: string };

export type MoveBlockReason = 'OUT_OF_BOUNDS' | 'WALL' | 'PIT' | 'DOOR_CLOSED' | 'OBJECT' | 'OCCUPIED' | 'COOLDOWN' | 'DEAD';
