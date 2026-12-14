// Sala de mazmorra: una instancia de DungeonSimulation + sus jugadores conectados.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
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
} from '@dungeon/shared';

interface Client {
  ws: WebSocket;
  playerId: string;
  name: string;
  accountId: string | null;
  accountName: string | null;
  /** performance.now() de la última orden recibida (o de la entrada). */
  lastActivity: number;
}

export interface RoomOptions {
  /** Expulsa a quien pase este tiempo sin enviar ninguna orden. 0 = nunca. */
  idleMs?: number;
  /** Reloj para la inactividad (por defecto performance.now; los tests lo cambian). */
  clock?: () => number;
}

/** Ganchos para que el RoomManager reaccione a lo que pasa en la sala. */
export interface RoomHooks {
  /** Un jugador acaba de entrar (`account` null si es invitado). */
  onJoin?(room: Room, name: string, account: { id: string; username: string } | null): void;
  /** Un jugador ha llegado a la salida (`accountId` null si es invitado). */
  onCleared?(room: Room, accountId: string | null): void;
  onPlayerDeath?(room: Room): void;
  /** El último jugador se ha ido. */
  onEmpty?(room: Room): void;
}

export class Room {
  private sim: DungeonSimulation;
  private readonly clients = new Map<WebSocket, Client>();
  private timer: NodeJS.Timeout | null = null;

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

  private clock(): number {
    return this.options.clock?.() ?? performance.now();
  }

  private createSim(): DungeonSimulation {
    return new DungeonSimulation(this.mapData, { now: performance.now() });
  }

  get size(): number {
    return this.clients.size;
  }

  /** Nombres de usuario de los jugadores con sesión que están dentro. */
  get accountNames(): string[] {
    const names: string[] = [];
    for (const c of this.clients.values()) if (c.accountName) names.push(c.accountName);
    return names;
  }

  isFull(): boolean {
    return this.clients.size >= this.maxPlayers;
  }

  join(ws: WebSocket, name: string, characterClass: CharacterClass, account: { id: string; username: string } | null): string {
    if (this.clients.size === 0) {
      // Sala vacía: instancia nueva (enemigos y mecanismos reiniciados).
      this.sim = this.createSim();
      this.start();
    }
    const playerId = randomUUID();
    this.clients.set(ws, {
      ws,
      playerId,
      name,
      accountId: account?.id ?? null,
      accountName: account?.username ?? null,
      lastActivity: this.clock(),
    });
    this.sim.addPlayer(playerId, name, characterClass);
    const room: RoomInfo = { ...this.info, account: account?.username ?? null };
    this.send(ws, { type: 'WELCOME', playerId, roomId: this.id, room, map: this.mapData, snapshot: this.sim.snapshot() });
    console.log(`[room ${this.id}] ${name} (${characterClass}) entra · ${this.clients.size}/${this.maxPlayers}`);
    this.hooks.onJoin?.(this, name, account);
    return playerId;
  }

  leave(ws: WebSocket): void {
    const c = this.clients.get(ws);
    if (!c) return;
    this.clients.delete(ws);
    this.sim.removePlayer(c.playerId);
    console.log(`[room ${this.id}] ${c.name} sale · ${this.clients.size}/${this.maxPlayers}`);
    if (this.clients.size === 0) {
      this.stop();
      this.hooks.onEmpty?.(this);
    }
  }

  handle(ws: WebSocket, cmd: PlayerCommand): void {
    const c = this.clients.get(ws);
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

  /**
   * Expulsa a los jugadores inactivos. Una pestaña olvidada responde a los
   * pings del latido y, tras un reinicio, se reconecta sola: sin esto ocuparía
   * una plaza para siempre. El ERROR hace que el cliente no se reconecte.
   */
  kickIdle(now: number): void {
    const idleMs = this.options.idleMs ?? 0;
    if (idleMs <= 0) return;
    const idle = [...this.clients.values()].filter((c) => now - c.lastActivity >= idleMs);
    for (const c of idle) {
      const minutes = Math.round(idleMs / 60_000);
      this.send(c.ws, {
        type: 'EVENTS',
        events: [{ type: 'LOG', text: `Desconectado por inactividad (${minutes} min sin jugar). Recarga la página para volver.`, tone: 'warn' }],
      });
      this.send(c.ws, { type: 'ERROR', message: 'Desconectado por inactividad.' });
      console.log(`[room ${this.id}] ${c.name} expulsado por inactividad`);
      this.leave(c.ws);
      c.ws.close(4001, 'Inactividad');
      this.announce(`${c.name} se ha desconectado por inactividad.`, 'system');
    }
  }

  private start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.kickIdle(this.clock());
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
      if (e.type === 'CLEARED') {
        const client = [...this.clients.values()].find((c) => c.playerId === e.playerId);
        this.hooks.onCleared?.(this, client?.accountId ?? null);
      }
      if (e.type === 'DEATH' && this.sim.getEntity(e.entityId)?.kind === 'PLAYER') this.hooks.onPlayerDeath?.(this);
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const c of this.clients.values()) {
      if (c.ws.readyState === c.ws.OPEN) c.ws.send(data);
    }
  }
}
