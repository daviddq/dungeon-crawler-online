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
  accountId: string | null;
  accountName: string | null;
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
  ) {
    this.sim = this.createSim();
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
    this.clients.set(ws, { ws, playerId, accountId: account?.id ?? null, accountName: account?.username ?? null });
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
    console.log(`[room ${this.id}] jugador sale · ${this.clients.size}/${this.maxPlayers}`);
    if (this.clients.size === 0) {
      this.stop();
      this.hooks.onEmpty?.(this);
    }
  }

  handle(ws: WebSocket, cmd: PlayerCommand): void {
    const c = this.clients.get(ws);
    if (!c) return;
    this.sim.handleCommand(c.playerId, cmd, performance.now());
    // Respuesta inmediata (no esperar al siguiente tick) para que el input se sienta ágil.
    this.flush();
  }

  /** Mensaje del servidor al registro de todos los jugadores. */
  announce(text: string, tone: LogTone): void {
    this.broadcast({ type: 'EVENTS', events: [{ type: 'LOG', text, tone }] });
  }

  private start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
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
