import { PROTOCOL_VERSION, type ClientMessage, type GameSnapshot, type PlayerCommand, type ServerMessage } from '@dungeon/shared';
import type { ConnectionHandlers, GameConnection, JoinRequest } from './connection';

/** MODO_ONLINE: WebSocket contra el servidor autoritativo. */
export class OnlineConnection implements GameConnection {
  readonly mode = 'online' as const;
  private ws: WebSocket | null = null;
  private clockOffset: number | null = null;

  constructor(private readonly url: string) {}

  serverNow(): number {
    return performance.now() + (this.clockOffset ?? 0);
  }

  private syncClock(snapshot: GameSnapshot): void {
    const sample = snapshot.now - performance.now();
    // Suavizado; los saltos grandes (pausas de pestaña) se aceptan directamente.
    if (this.clockOffset === null || Math.abs(sample - this.clockOffset) > 500) this.clockOffset = sample;
    else this.clockOffset = this.clockOffset * 0.9 + sample * 0.1;
  }

  connect(join: JoinRequest, handlers: ConnectionHandlers): void {
    handlers.onStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      handlers.onStatus('error', String(err));
      return;
    }
    this.ws = ws;
    ws.addEventListener('open', () => {
      const msg: ClientMessage = { type: 'JOIN', name: join.name, characterClass: join.characterClass, protocol: PROTOCOL_VERSION };
      ws.send(JSON.stringify(msg));
    });
    ws.addEventListener('message', (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'WELCOME':
          this.syncClock(msg.snapshot);
          handlers.onStatus('connected');
          handlers.onWelcome(msg.playerId, msg.map, msg.snapshot);
          break;
        case 'STATE':
          this.syncClock(msg.snapshot);
          handlers.onState(msg.snapshot);
          break;
        case 'EVENTS':
          handlers.onEvents(msg.events);
          break;
        case 'ERROR':
          handlers.onStatus('error', msg.message);
          break;
      }
    });
    ws.addEventListener('close', () => handlers.onStatus('disconnected'));
    ws.addEventListener('error', () => handlers.onStatus('error', `No se pudo conectar a ${this.url}`));
  }

  send(cmd: PlayerCommand): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(cmd));
  }

  dispose(): void {
    this.ws?.close();
    this.ws = null;
  }
}
