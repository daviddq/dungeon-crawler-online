// Client <-> server protocol (JSON over WebSocket).
import type {
  Biome,
  CharacterClass,
  DungeonMapData,
  GameEvent,
  GameSnapshot,
  MoveDirection,
  SkillId,
  TurnDirection,
} from './types.js';
import { SKILL_IDS } from './types.js';

/**
 * v2: JOIN with session token and dungeon; WELCOME with room info.
 * v3: loot, keys, chests, timers and new enemies in the snapshot.
 * v4: class-specific skills, passive block and blessing.
 */
export const PROTOCOL_VERSION = 4;
export const MAX_CHAT_LENGTH = 140;
export const MAX_NAME_LENGTH = 20;
/** Party invite codes: no 0/O or 1/I, so they can be dictated without mistakes. */
export const PARTY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PARTY_CODE_LENGTH = 6;
const PARTY_CODE_RE = new RegExp(`^[${PARTY_CODE_ALPHABET}]{${PARTY_CODE_LENGTH}}$`);

/** Normalizes a hand-typed party code (uppercase, no spaces); null if invalid. */
export function normalizePartyCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return PARTY_CODE_RE.test(code) ? code : null;
}

export type PlayerCommand =
  | { type: 'MOVE'; dir: MoveDirection }
  | { type: 'TURN'; dir: TurnDirection }
  | { type: 'INTERACT' }
  | { type: 'SKILL'; skill: SkillId }
  | { type: 'CHAT'; text: string };

export interface JoinMessage {
  type: 'JOIN';
  name: string;
  characterClass: CharacterClass;
  protocol: number;
  /** Session token (accounts). If valid, the name is the account's. */
  token?: string;
  /** Dungeon to play; without it, the test crypt. */
  dungeonId?: string;
  /**
   * Resume token from the previous WELCOME: after a drop, the server returns
   * the same player if it still holds it. Otherwise, you join as a new one.
   */
  resume?: string;
  /**
   * Party: without it, a public instance (with whoever is playing); `new`, a
   * new private instance; a code, that party's private instance.
   */
  party?: string;
}

export type ClientMessage = JoinMessage | PlayerCommand;

/** What is being played in the room. */
export interface RoomInfo {
  /** null = test crypt. */
  dungeonId: string | null;
  /** The author's own draft: clearing it publishes it (anti-troll rule). */
  validationRun: boolean;
  /** Name of the account used to join, if there is a session. */
  account: string | null;
  /** Invite code if the instance is private; null if public. */
  party: string | null;
  /**
   * World plot where the dungeon sits, with its biome: the exit is a portal
   * that leads back there. The crypt is at the center of the world.
   * null = no plot (draft, test map). Optional: servers older than
   * 2026-12-15 do not send it.
   */
  plot?: WorldPlot | null;
}

/** World map tile and its biome. */
export interface WorldPlot {
  x: number;
  y: number;
  biome: Biome;
}

export type ServerMessage =
  | {
      type: 'WELCOME';
      playerId: string;
      roomId: string;
      room: RoomInfo;
      map: DungeonMapData;
      snapshot: GameSnapshot;
      /** Secret to recover this player on reconnect (`JOIN.resume`). */
      resumeToken: string;
      /** true if it is the same player as before the drop. */
      resumed: boolean;
    }
  | { type: 'STATE'; snapshot: GameSnapshot }
  | { type: 'EVENTS'; events: GameEvent[] }
  | { type: 'ERROR'; message: string };

const MOVE_DIRS: readonly MoveDirection[] = ['FORWARD', 'BACKWARD', 'STRAFE_LEFT', 'STRAFE_RIGHT'];
const TURN_DIRS: readonly TurnDirection[] = ['LEFT', 'RIGHT'];
const CLASS_IDS: readonly CharacterClass[] = ['WARRIOR', 'MAGE', 'RANGER', 'CLERIC'];

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v);
}

export function sanitizeText(text: string, max: number): string {
  // Strip control characters and trim.
  return text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

/** Validates a received message (untrusted source). Returns null if invalid. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  let msg: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > 2048) return null;
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof msg !== 'object' || msg === null) return null;
  const m = msg as Record<string, unknown>;
  switch (m.type) {
    case 'JOIN': {
      if (typeof m.name !== 'string' || !oneOf(CLASS_IDS, m.characterClass)) return null;
      const name = sanitizeText(m.name, MAX_NAME_LENGTH) || 'Adventurer';
      const join: JoinMessage = { type: 'JOIN', name, characterClass: m.characterClass, protocol: Number(m.protocol) || 0 };
      if (typeof m.token === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(m.token)) join.token = m.token;
      if (typeof m.dungeonId === 'string' && /^[0-9a-f-]{36}$/i.test(m.dungeonId)) join.dungeonId = m.dungeonId.toLowerCase();
      if (typeof m.resume === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(m.resume)) join.resume = m.resume;
      if (m.party === 'new') join.party = 'new';
      else if (typeof m.party === 'string') {
        const code = normalizePartyCode(m.party);
        if (code) join.party = code;
      }
      return join;
    }
    case 'MOVE':
      return oneOf(MOVE_DIRS, m.dir) ? { type: 'MOVE', dir: m.dir } : null;
    case 'TURN':
      return oneOf(TURN_DIRS, m.dir) ? { type: 'TURN', dir: m.dir } : null;
    case 'INTERACT':
      return { type: 'INTERACT' };
    case 'SKILL':
      return oneOf(SKILL_IDS, m.skill) ? { type: 'SKILL', skill: m.skill } : null;
    case 'CHAT': {
      if (typeof m.text !== 'string') return null;
      const text = sanitizeText(m.text, MAX_CHAT_LENGTH);
      return text ? { type: 'CHAT', text } : null;
    }
    default:
      return null;
  }
}
