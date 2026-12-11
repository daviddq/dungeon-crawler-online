// Sala de mazmorra: una instancia de DungeonSimulation + sus jugadores conectados.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  DungeonSimulation,
  TICK_MS,
  type CharacterClass,
  type DungeonMapData,
  type PlayerCommand,
  type ServerMessage,
} from '@dungeon/shared';
import { recordDungeonStat } from './persistence.js';

interface Client {
  ws: WebSocket;
  playerId: string;
}

export class Room {
  private sim: DungeonSimulation;
  private readonly clients = new Map<WebSocket, Client>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly id: string,
    private readonly mapData: DungeonMapData,
    private readonly maxPlayers: number,
    /** UUID de `dungeons` para estadísticas (null = mapa de prueba). */
    private readonly dungeonId: string | null,
  ) {
    this.sim = this.createSim();
  }

  private createSim(): DungeonSimulation {
    return new DungeonSimulation(this.mapData, { now: performance.now() });
  }

  get size(): number {
    return this.clients.size;
  }

  isFull(): boolean {
    return this.clients.size >= this.maxPlayers;
  }

  join(ws: WebSocket, name: string, characterClass: CharacterClass): string {
    if (this.clients.size === 0) {
      // Sala vacía: instancia nueva (enemigos y mecanismos reiniciados).
      this.sim = this.createSim();
      this.start();
    }
    const playerId = randomUUID();
    this.clients.set(ws, { ws, playerId });
    this.sim.addPlayer(playerId, name, characterClass);
    this.send(ws, { type: 'WELCOME', playerId, roomId: this.id, map: this.mapData, snapshot: this.sim.snapshot() });
    console.log(`[room ${this.id}] ${name} (${characterClass}) entra · ${this.clients.size}/${this.maxPlayers}`);
    return playerId;
  }

  leave(ws: WebSocket): void {
    const c = this.clients.get(ws);
    if (!c) return;
    this.clients.delete(ws);
    this.sim.removePlayer(c.playerId);
    console.log(`[room ${this.id}] jugador sale · ${this.clients.size}/${this.maxPlayers}`);
    if (this.clients.size === 0) this.stop();
  }

  handle(ws: WebSocket, cmd: PlayerCommand): void {
    const c = this.clients.get(ws);
    if (!c) return;
    this.sim.handleCommand(c.playerId, cmd, performance.now());
    // Respuesta inmediata (no esperar al siguiente tick) para que el input se sienta ágil.
    this.flush();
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
    if (events.length > 0) {
      this.broadcast({ type: 'EVENTS', events });
      if (this.dungeonId) {
        for (const e of events) {
          if (e.type === 'CLEARED') void recordDungeonStat(this.dungeonId, 'clear');
          if (e.type === 'DEATH' && this.sim.getEntity(e.entityId)?.kind === 'PLAYER') void recordDungeonStat(this.dungeonId, 'death');
        }
      }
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
