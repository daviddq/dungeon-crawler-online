// Dungeon room: one DungeonSimulation instance + its players.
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
  /** null while the player is away (connection lost). */
  ws: WebSocket | null;
  playerId: string;
  name: string;
  accountId: string | null;
  accountName: string | null;
  /** Secret to recover this player on reconnect. */
  resumeToken: string;
  /** performance.now() of the last command received (or of the join). */
  lastActivity: number;
  /** Time (room clock) at which the connection was lost. */
  awaySince: number | null;
}

export type Account = { id: string; username: string };

export interface RoomOptions {
  /** Kicks anyone who goes this long without sending any command. 0 = never. */
  idleMs?: number;
  /**
   * How long a player whose connection dropped is held, in case they
   * return with their resume token. 0 = they leave immediately.
   */
  reconnectGraceMs?: number;
  /** Clock for idleness and absences (performance.now by default; tests override it). */
  clock?: () => number;
}

/** Hooks for the RoomManager to react to what happens in the room. */
export interface RoomHooks {
  /** A player has just joined (`account` null if a guest). Does not fire on resume. */
  onJoin?(room: Room, name: string, account: Account | null): void;
  /** A player has reached the exit (`accountId` null if a guest). */
  onCleared?(room: Room, accountId: string | null): void;
  onPlayerDeath?(room: Room): void;
  /** The last player has left (neither connected nor away). */
  onEmpty?(room: Room): void;
}

/** WebSocket close codes that mean "I am leaving" (not a drop). */
const INTENTIONAL_CLOSE_CODES = new Set([1000, 1001]);

export class Room {
  private sim: DungeonSimulation;
  /** By playerId: connected and away. */
  private readonly players = new Map<string, Client>();
  private readonly bySocket = new Map<WebSocket, Client>();
  private timer: NodeJS.Timeout | null = null;
  /** The dungeon's plot in the world; refreshed on every join (the author may move it). */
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

  /** Plot announced in upcoming WELCOMEs. */
  setPlot(plot: WorldPlot | null): void {
    this.plot = plot;
  }

  private clock(): number {
    return this.options.clock?.() ?? performance.now();
  }

  private createSim(): DungeonSimulation {
    return new DungeonSimulation(this.mapData, { now: performance.now() });
  }

  /** Slots taken: connected players plus away ones who can still return. */
  get size(): number {
    return this.players.size;
  }

  /** Players with a connection. */
  get connectedCount(): number {
    return this.bySocket.size;
  }

  /** Usernames of the logged-in players inside. */
  get accountNames(): string[] {
    const names: string[] = [];
    for (const c of this.players.values()) if (c.accountName) names.push(c.accountName);
    return names;
  }

  isFull(): boolean {
    return this.players.size >= this.maxPlayers;
  }

  /** Does this room hold the player with that resume token? */
  hasResumeToken(token: string): boolean {
    for (const c of this.players.values()) if (c.resumeToken === token) return true;
    return false;
  }

  join(ws: WebSocket, name: string, characterClass: CharacterClass, account: Account | null): string {
    if (this.players.size === 0) {
      // Empty room: new instance (enemies and mechanisms reset).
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
    console.log(`[room ${this.id}] ${name} (${characterClass}) joins · ${this.players.size}/${this.maxPlayers}`);
    this.hooks.onJoin?.(this, name, account);
    return client.playerId;
  }

  /**
   * Gives a held player their character back, in the same place and state.
   * The account must match the one from the original join. If the old
   * connection is still open (a drop the server has not detected yet), it is
   * replaced. Returns the playerId, or null if there is nothing to resume.
   */
  resume(ws: WebSocket, token: string, account: Account | null): string | null {
    const client = [...this.players.values()].find((c) => c.resumeToken === token);
    if (!client || client.accountId !== (account?.id ?? null)) return null;
    const old = client.ws;
    if (old && old !== ws) {
      this.bySocket.delete(old);
      old.close(4002, 'Replaced by a new connection');
    }
    client.ws = ws;
    client.awaySince = null;
    this.bySocket.set(ws, client);
    this.sim.setPlayerAway(client.playerId, false);
    this.welcome(client, true);
    console.log(`[room ${this.id}] ${client.name} resumes · ${this.connectedCount}/${this.players.size} connected`);
    this.flush();
    return client.playerId;
  }

  /**
   * A player's connection has closed. A clean close (tab closed, leaving)
   * removes them from the room; a drop leaves them away for
   * `reconnectGraceMs` in case they return.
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
    console.log(`[room ${this.id}] ${c.name} loses connection (code ${code ?? '?'}); held for ${Math.round(graceMs / 1000)} s`);
    this.flush();
  }

  /** Removes a player immediately, connected or not. */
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
    console.log(`[room ${this.id}] ${c.name} leaves · ${this.players.size}/${this.maxPlayers}`);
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
    // Immediate response (don't wait for the next tick) so input feels snappy.
    this.flush();
  }

  /** Server message to every player's log. */
  announce(text: string, tone: LogTone): void {
    this.broadcast({ type: 'EVENTS', events: [{ type: 'LOG', text, tone }] });
  }

  /** Closes the room for everyone with a message (e.g. dungeon removed). */
  closeAll(message: string): void {
    for (const c of [...this.players.values()]) {
      const ws = c.ws;
      if (ws) {
        this.send(ws, { type: 'ERROR', message });
        ws.close(4003, 'Room closed');
      }
      this.remove(c);
    }
  }

  /**
   * Kicks idle players. A forgotten tab answers the heartbeat pings and,
   * after a restart, reconnects on its own: without this it would hold a slot
   * forever. The ERROR makes the client not reconnect.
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
        events: [{ type: 'LOG', text: `Disconnected for inactivity (${minutes} min without playing). Reload the page to return.`, tone: 'warn' }],
      });
      this.send(ws, { type: 'ERROR', message: 'Disconnected for inactivity.' });
      console.log(`[room ${this.id}] ${c.name} kicked for inactivity`);
      this.remove(c);
      ws.close(4001, 'Inactivity');
      this.announce(`${c.name} was disconnected for inactivity.`, 'system');
    }
  }

  /** Removes away players who did not return in time. */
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
      if (!this.timer) return; // the room has emptied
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
