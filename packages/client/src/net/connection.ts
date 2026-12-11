import type { CharacterClass, DungeonMapData, GameEvent, GameSnapshot, PlayerCommand } from '@dungeon/shared';

export type GameMode = 'offline' | 'online';
export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface JoinRequest {
  name: string;
  characterClass: CharacterClass;
}

export interface ConnectionHandlers {
  onWelcome(playerId: string, map: DungeonMapData, snapshot: GameSnapshot): void;
  onState(snapshot: GameSnapshot): void;
  onEvents(events: GameEvent[]): void;
  onStatus(status: ConnectionStatus, detail?: string): void;
}

/**
 * Abstracción de transporte: el juego no sabe si la simulación corre en el
 * navegador (MODO_OFFLINE) o en el servidor autoritativo (MODO_ONLINE).
 */
export interface GameConnection {
  readonly mode: GameMode;
  connect(join: JoinRequest, handlers: ConnectionHandlers): void;
  send(cmd: PlayerCommand): void;
  /** Reloj estimado de la simulación autoritativa (ms). */
  serverNow(): number;
  dispose(): void;
}
