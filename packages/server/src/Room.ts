// Sala de mazmorra: una instancia de DungeonSimulation + sus jugadores.
import { performance } from 'node:perf_hooks';
import { randomBytes, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  DungeonSimulation,
  TICK_MS,
  type CharacterClass,
  type DungeonMapData,
  type LogTone,
  type PlayerCommand,
  type RoomInfo,
  type ServerMessage,
  type WorldPlot,
} from '@dungeon/shared';

interface Client {
  /** null mientras el jugador está ausente (conexión perdida). */
  ws: WebSocket | null;
  playerId: string;
  name: string;
  accountId: string | null;
  accountName: string | null;
  /** Secreto para recuperar este jugador al reconectar. */
  resumeToken: string;
  /** performance.now() de la última orden recibida (o de la entrada). */
  lastActivity: number;
  /** Instante (reloj de la sala) en que perdió la conexión. */
  awaySince: number | null;
}

export type Account = { id: string; username: string };

export interface RoomOptions {
  /** Expulsa a quien pase este tiempo sin enviar ninguna orden. 0 = nunca. */
  idleMs?: number;
  /**
   * Tiempo que se guarda a un jugador cuya conexión se ha cortado, por si
   * vuelve con su token de reanudación. 0 = se va en el acto.
   */
  reconnectGraceMs?: number;
  /** Reloj para la inactividad y las ausencias (por defecto performance.now; los tests lo cambian). */
  clock?: () => number;
}

/** Ganchos para que el RoomManager reaccione a lo que pasa en la sala. */
export interface RoomHooks {
  /** Un jugador acaba de entrar (`account` null si es invitado). No salta al reanudar. */
  onJoin?(room: Room, name: string, account: Account | null): void;
  /** Un jugador ha llegado a la salida (`accountId` null si es invitado). */
  onCleared?(room: Room, accountId: string | null): void;
  onPlayerDeath?(room: Room): void;
  /** El último jugador se ha ido (ni conectado ni ausente). */
  onEmpty?(room: Room): void;
}

/** Códigos de cierre de WebSocket que significan "me voy" (no un corte). */
const INTENTIONAL_CLOSE_CODES = new Set([1000, 1001]);

export class Room {
  private sim: DungeonSimulation;
  /** Por playerId: conectados y ausentes. */
  private readonly players = new Map<string, Client>();
  private readonly bySocket = new Map<WebSocket, Client>();
  private timer: NodeJS.Timeout | null = null;
  /** Parcela de la mazmorra en el mundo; se refresca en cada entrada (el autor puede moverla). */
  private plot: WorldPlot | null = null;

  constructor(
    readonly id: string,
    readonly mapData: DungeonMapData,
    readonly maxPlayers: number,
    readonly info: Omit<RoomInfo, 'account'>,
    private readonly hooks: RoomHooks = {},
    private readonly options: RoomOptions = {},
  ) {
    this.sim = this.createSim();
  }

  /** Parcela que se anuncia en los próximos WELCOME. */
  setPlot(plot: WorldPlot | null): void {
    this.plot = plot;
  }

  private clock(): number {
    return this.options.clock?.() ?? performance.now();
  }

  private createSim(): DungeonSimulation {
    return new DungeonSimulation(this.mapData, { now: performance.now() });
  }

  /** Plazas ocupadas: conectados más ausentes que aún pueden volver. */
  get size(): number {
    return this.players.size;
  }

  /** Jugadores con conexión. */
  get connectedCount(): number {
    return this.bySocket.size;
  }

  /** Nombres de usuario de los jugadores con sesión que están dentro. */
  get accountNames(): string[] {
    const names: string[] = [];
    for (const c of this.players.values()) if (c.accountName) names.push(c.accountName);
    return names;
  }

  isFull(): boolean {
    return this.players.size >= this.maxPlayers;
  }

  /** ¿Guarda esta sala al jugador de ese token de reanudación? */
  hasResumeToken(token: string): boolean {
    for (const c of this.players.values()) if (c.resumeToken === token) return true;
    return false;
  }

  join(ws: WebSocket, name: string, characterClass: CharacterClass, account: Account | null): string {
    if (this.players.size === 0) {
      // Sala vacía: instancia nueva (enemigos y mecanismos reiniciados).
      this.sim = this.createSim();
      this.start();
    }
    const client: Client = {
      ws,
      playerId: randomUUID(),
      name,
      accountId: account?.id ?? null,
      accountName: account?.username ?? null,
      resumeToken: randomBytes(24).toString('base64url'),
      lastActivity: this.clock(),
      awaySince: null,
    };
    this.players.set(client.playerId, client);
    this.bySocket.set(ws, client);
    this.sim.addPlayer(client.playerId, name, characterClass);
    this.welcome(client, false);
    console.log(`[room ${this.id}] ${name} (${characterClass}) entra · ${this.players.size}/${this.maxPlayers}`);
    this.hooks.onJoin?.(this, name, account);
    return client.playerId;
  }

  /**
   * Devuelve a un jugador guardado su personaje, en el mismo sitio y estado.
   * La cuenta debe coincidir con la de la entrada original. Si la conexión
   * antigua sigue abierta (corte que el servidor aún no ha detectado), se
   * sustituye. Devuelve el playerId, o null si no hay nada que reanudar.
   */
  resume(ws: WebSocket, token: string, account: Account | null): string | null {
    const client = [...this.players.values()].find((c) => c.resumeToken === token);
    if (!client || client.accountId !== (account?.id ?? null)) return null;
    const old = client.ws;
    if (old && old !== ws) {
      this.bySocket.delete(old);
      old.close(4002, 'Sustituida por una conexión nueva');
    }
    client.ws = ws;
    client.awaySince = null;
    this.bySocket.set(ws, client);
    this.sim.setPlayerAway(client.playerId, false);
    this.welcome(client, true);
    console.log(`[room ${this.id}] ${client.name} reanuda · ${this.connectedCount}/${this.players.size} conectados`);
    this.flush();
    return client.playerId;
  }

  /**
   * La conexión de un jugador se ha cerrado. Un cierre limpio (pestaña
   * cerrada, salir) lo saca de la sala; un corte lo deja ausente durante
   * `reconnectGraceMs` por si vuelve.
   */
  disconnect(ws: WebSocket, code?: number): void {
    const c = this.bySocket.get(ws);
    if (!c) return;
    this.bySocket.delete(ws);
    c.ws = null;
    const graceMs = this.options.reconnectGraceMs ?? 0;
    if (graceMs <= 0 || (code !== undefined && INTENTIONAL_CLOSE_CODES.has(code))) {
      this.remove(c);
      return;
    }
    c.awaySince = this.clock();
    this.sim.setPlayerAway(c.playerId, true);
    console.log(`[room ${this.id}] ${c.name} pierde la conexión (código ${code ?? '?'}); se le guarda ${Math.round(graceMs / 1000)} s`);
    this.flush();
  }

  /** Saca a un jugador ya, conectado o no. */
  leave(ws: WebSocket): void {
    const c = this.bySocket.get(ws);
    if (!c) return;
    this.bySocket.delete(ws);
    this.remove(c);
  }

  private remove(c: Client): void {
    if (c.ws) this.bySocket.delete(c.ws);
    this.players.delete(c.playerId);
    this.sim.removePlayer(c.playerId);
    console.log(`[room ${this.id}] ${c.name} sale · ${this.players.size}/${this.maxPlayers}`);
    if (this.players.size === 0) {
      this.stop();
      this.hooks.onEmpty?.(this);
    } else {
      this.flush();
    }
  }

  handle(ws: WebSocket, cmd: PlayerCommand): void {
    const c = this.bySocket.get(ws);
    if (!c) return;
    c.lastActivity = this.clock();
    this.sim.handleCommand(c.playerId, cmd, performance.now());
    // Respuesta inmediata (no esperar al siguiente tick) para que el input se sienta ágil.
    this.flush();
  }

  /** Mensaje del servidor al registro de todos los jugadores. */
  announce(text: string, tone: LogTone): void {
    this.broadcast({ type: 'EVENTS', events: [{ type: 'LOG', text, tone }] });
  }

  /** Cierra la sala para todos con un mensaje (p. ej., mazmorra retirada). */
  closeAll(message: string): void {
    for (const c of [...this.players.values()]) {
      const ws = c.ws;
      if (ws) {
        this.send(ws, { type: 'ERROR', message });
        ws.close(4003, 'Sala cerrada');
      }
      this.remove(c);
    }
  }

  /**
   * Expulsa a los jugadores inactivos. Una pestaña olvidada responde a los
   * pings del latido y, tras un reinicio, se reconecta sola: sin esto ocuparía
   * una plaza para siempre. El ERROR hace que el cliente no se reconecte.
   */
  kickIdle(now: number): void {
    const idleMs = this.options.idleMs ?? 0;
    if (idleMs <= 0) return;
    const idle = [...this.players.values()].filter((c) => c.ws && now - c.lastActivity >= idleMs);
    for (const c of idle) {
      const ws = c.ws as WebSocket;
      const minutes = Math.round(idleMs / 60_000);
      this.send(ws, {
        type: 'EVENTS',
        events: [{ type: 'LOG', text: `Desconectado por inactividad (${minutes} min sin jugar). Recarga la página para volver.`, tone: 'warn' }],
      });
      this.send(ws, { type: 'ERROR', message: 'Desconectado por inactividad.' });
      console.log(`[room ${this.id}] ${c.name} expulsado por inactividad`);
      this.remove(c);
      ws.close(4001, 'Inactividad');
      this.announce(`${c.name} se ha desconectado por inactividad.`, 'system');
    }
  }

  /** Saca a los ausentes que no han vuelto a tiempo. */
  expireAway(now: number): void {
    const graceMs = this.options.reconnectGraceMs ?? 0;
    const gone = [...this.players.values()].filter((c) => c.awaySince !== null && now - c.awaySince >= graceMs);
    for (const c of gone) this.remove(c);
  }

  private welcome(c: Client, resumed: boolean): void {
    if (!c.ws) return;
    const room: RoomInfo = { ...this.info, account: c.accountName, plot: this.plot };
    this.send(c.ws, {
      type: 'WELCOME',
      playerId: c.playerId,
      roomId: this.id,
      room,
      map: this.mapData,
      snapshot: this.sim.snapshot(),
      resumeToken: c.resumeToken,
      resumed,
    });
  }

  private start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const now = this.clock();
      this.kickIdle(now);
      this.expireAway(now);
      if (!this.timer) return; // la sala se ha vaciado
      this.sim.update(performance.now());
      this.flush();
    }, TICK_MS);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private flush(): void {
    const events = this.sim.drainEvents();
    if (this.sim.consumeDirty()) this.broadcast({ type: 'STATE', snapshot: this.sim.snapshot() });
    if (events.length === 0) return;
    this.broadcast({ type: 'EVENTS', events });
    for (const e of events) {
      if (e.type === 'CLEARED') this.hooks.onCleared?.(this, this.players.get(e.playerId)?.accountId ?? null);
      if (e.type === 'DEATH' && this.sim.getEntity(e.entityId)?.kind === 'PLAYER') this.hooks.onPlayerDeath?.(this);
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const ws of this.bySocket.keys()) {
      if (ws.readyState === ws.OPEN) ws.send(data);
    }
  }
}
