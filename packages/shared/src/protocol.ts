// Protocolo cliente <-> servidor (JSON sobre WebSocket).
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
 * v2: JOIN con token de sesión y mazmorra; WELCOME con info de sala.
 * v3: botín, llaves, cofres, temporizadores y nuevos enemigos en el snapshot.
 * v4: habilidades propias de cada clase, bloqueo pasivo y bendición.
 */
export const PROTOCOL_VERSION = 4;
export const MAX_CHAT_LENGTH = 140;
export const MAX_NAME_LENGTH = 20;
/** Códigos de invitación de grupo: sin 0/O ni 1/I, para dictarlos sin errores. */
export const PARTY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PARTY_CODE_LENGTH = 6;
const PARTY_CODE_RE = new RegExp(`^[${PARTY_CODE_ALPHABET}]{${PARTY_CODE_LENGTH}}$`);

/** Normaliza un código de grupo escrito a mano (mayúsculas, sin espacios); null si no es válido. */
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
  /** Token de sesión (cuentas). Si es válido, el nombre es el de la cuenta. */
  token?: string;
  /** Mazmorra a jugar; sin ella, la cripta de pruebas. */
  dungeonId?: string;
  /**
   * Token de reanudación del WELCOME anterior: tras un corte, el servidor
   * devuelve el mismo jugador si aún lo guarda. Si no, se entra como nuevo.
   */
  resume?: string;
  /**
   * Grupo: sin él, una instancia pública (con quien esté jugando); `new`, una
   * instancia privada nueva; un código, la instancia privada de ese grupo.
   */
  party?: string;
}

export type ClientMessage = JoinMessage | PlayerCommand;

/** Qué se está jugando en la sala. */
export interface RoomInfo {
  /** null = cripta de pruebas. */
  dungeonId: string | null;
  /** Borrador del propio autor: superarlo la publica (regla anti-troll). */
  validationRun: boolean;
  /** Nombre de la cuenta con la que se ha entrado, si hay sesión. */
  account: string | null;
  /** Código de invitación si la instancia es privada; null si es pública. */
  party: string | null;
  /**
   * Parcela del mundo donde está la mazmorra, con su bioma: la salida es un
   * portal que lleva de vuelta allí. La cripta está en el centro del mundo.
   * null = sin parcela (borrador, mapa de prueba). Opcional: los servidores
   * anteriores a 2026-12-15 no la envían.
   */
  plot?: WorldPlot | null;
}

/** Casilla del mapamundi y su bioma. */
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
      /** Secreto para recuperar este jugador al reconectar (`JOIN.resume`). */
      resumeToken: string;
      /** true si es el mismo jugador de antes del corte. */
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
  // Quita caracteres de control y recorta.
  return text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

/** Valida un mensaje recibido (origen no confiable). Devuelve null si no es válido. */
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
      const name = sanitizeText(m.name, MAX_NAME_LENGTH) || 'Aventurero';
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
