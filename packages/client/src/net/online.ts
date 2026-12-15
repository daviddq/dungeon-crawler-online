import { PROTOCOL_VERSION, type ClientMessage, type GameSnapshot, type PlayerCommand, type ServerMessage } from '@dungeon/shared';
import type { ConnectionHandlers, GameConnection, JoinRequest } from './connection';

/** Retardos entre reintentos de reconexión (ms); el último se repite. */
const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
/** Intentos antes de rendirse y dar la conexión por perdida (~1 min). */
const MAX_RECONNECT_ATTEMPTS = 10;

/**
 * MODO_ONLINE: WebSocket contra el servidor autoritativo.
 *
 * Si la conexión se cae después de haber entrado en la sala, reintenta con
 * espera creciente y vuelve a enviar `JOIN` con el token de reanudación del
 * último `WELCOME`. Si el servidor aún guarda al jugador (un minuto por
 * defecto), lo devuelve en su sitio; si no, entra como uno nuevo.
 * Un fallo en la primera conexión o un `ERROR` del servidor no se reintentan.
 */
export class OnlineConnection implements GameConnection {
  readonly mode = 'online' as const;
  private ws: WebSocket | null = null;
  private clockOffset: number | null = null;
  private join: JoinRequest | null = null;
  private handlers: ConnectionHandlers | null = null;
  private everWelcomed = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private resumeToken: string | null = null;

  constructor(
    private readonly url: string,
    /**
     * Token de sesión, mazmorra y grupo (`new` o un código) elegidos. Se
     * reenvían al reconectar; tras entrar en un grupo privado, con su código.
     */
    private readonly target: { token?: string; dungeonId?: string; party?: string } = {},
  ) {}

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
    this.join = join;
    this.handlers = handlers;
    handlers.onStatus('connecting');
    this.open();
  }

  private open(): void {
    const handlers = this.handlers;
    const join = this.join;
    if (!handlers || !join || this.disposed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      if (this.everWelcomed) this.scheduleReconnect();
      else handlers.onStatus('error', String(err));
      return;
    }
    this.ws = ws;
    let fatal = false;
    ws.addEventListener('open', () => {
      const msg: ClientMessage = {
        type: 'JOIN',
        name: join.name,
        characterClass: join.characterClass,
        protocol: PROTOCOL_VERSION,
        ...(this.target.token ? { token: this.target.token } : {}),
        ...(this.target.dungeonId ? { dungeonId: this.target.dungeonId } : {}),
        ...(this.target.party ? { party: this.target.party } : {}),
        ...(this.resumeToken ? { resume: this.resumeToken } : {}),
      };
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
          this.everWelcomed = true;
          this.attempts = 0;
          this.resumeToken = msg.resumeToken ?? null;
          // Si no se puede reanudar, volver al mismo grupo (y no crear otro con `new`).
          if (msg.room.party) this.target.party = msg.room.party;
          else delete this.target.party;
          this.syncClock(msg.snapshot);
          handlers.onStatus('connected');
          handlers.onWelcome(msg.playerId, msg.map, msg.snapshot, msg.room, msg.resumed === true);
          break;
        case 'STATE':
          this.syncClock(msg.snapshot);
          handlers.onState(msg.snapshot);
          break;
        case 'EVENTS':
          handlers.onEvents(msg.events);
          break;
        case 'ERROR':
          // Protocolo incompatible o sala llena: reintentar no lo arregla.
          fatal = true;
          handlers.onStatus('error', msg.message);
          break;
      }
    });
    ws.addEventListener('close', () => {
      if (this.ws !== ws) return; // Socket antiguo ya reemplazado o cerrado a propósito.
      this.ws = null;
      if (this.disposed || fatal || !this.everWelcomed) handlers.onStatus('disconnected');
      else this.scheduleReconnect();
    });
    ws.addEventListener('error', () => {
      // En los reintentos el error siempre va seguido de `close`, que decide.
      if (!this.everWelcomed) handlers.onStatus('error', 'No se pudo conectar con el servidor. Prueba otra vez en un momento.');
    });
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.handlers) return;
    if (this.attempts >= MAX_RECONNECT_ATTEMPTS) {
      this.handlers.onStatus('disconnected');
      return;
    }
    const delay = RECONNECT_DELAYS_MS[Math.min(this.attempts, RECONNECT_DELAYS_MS.length - 1)] as number;
    this.attempts++;
    this.handlers.onStatus('reconnecting', String(delay));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  send(cmd: PlayerCommand): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(cmd));
  }

  dispose(): void {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    // 1000 = salida voluntaria: el servidor no guarda al jugador.
    ws?.close(1000);
  }
}
