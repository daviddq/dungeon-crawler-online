import type { CharacterClass, DungeonMapData, GameEvent, GameSnapshot, PlayerCommand, RoomInfo } from '@dungeon/shared';

export type GameMode = 'offline' | 'online';
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export interface JoinRequest {
  name: string;
  characterClass: CharacterClass;
}

export interface ConnectionHandlers {
  /** `resumed`: tras un corte, el servidor ha devuelto el mismo jugador. */
  onWelcome(playerId: string, map: DungeonMapData, snapshot: GameSnapshot, room: RoomInfo, resumed: boolean): void;
  onState(snapshot: GameSnapshot): void;
  onEvents(events: GameEvent[]): void;
  /**
   * `reconnecting` solo llega tras haber estado conectado; `detail` es el
   * retardo en ms hasta el próximo intento. Tras reconectar se recibe un
   * nuevo `onWelcome`: el mismo jugador si el servidor aún lo guardaba, o
   * uno nuevo (con otro `playerId`) si no.
   */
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
