import type { CharacterClass, DungeonMapData, GameEvent, GameSnapshot, PlayerCommand, RoomInfo } from '@dungeon/shared';

export type GameMode = 'offline' | 'online';
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export interface JoinRequest {
  name: string;
  characterClass: CharacterClass;
}

export interface ConnectionHandlers {
  /** `resumed`: after a drop, the server has returned the same player. */
  onWelcome(playerId: string, map: DungeonMapData, snapshot: GameSnapshot, room: RoomInfo, resumed: boolean): void;
  onState(snapshot: GameSnapshot): void;
  onEvents(events: GameEvent[]): void;
  /**
   * `reconnecting` only arrives after having been connected; `detail` is the
   * delay in ms until the next attempt. After reconnecting, a
   * new `onWelcome` is received: the same player if the server still held it, or
   * a new one (with a different `playerId`) if not.
   */
  onStatus(status: ConnectionStatus, detail?: string): void;
}

/**
 * Transport abstraction: the game doesn't know whether the simulation runs in the
 * browser (OFFLINE mode) or on the authoritative server (ONLINE mode).
 */
export interface GameConnection {
  readonly mode: GameMode;
  connect(join: JoinRequest, handlers: ConnectionHandlers): void;
  send(cmd: PlayerCommand): void;
  /** Estimated clock of the authoritative simulation (ms). */
  serverNow(): number;
  dispose(): void;
}
