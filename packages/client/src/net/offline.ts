import { DungeonSimulation, TEST_DUNGEON, TICK_MS, type DungeonMapData, type PlayerCommand } from '@dungeon/shared';
import type { ConnectionHandlers, GameConnection, JoinRequest } from './connection';

/** MODO_OFFLINE: la misma simulación del servidor, corriendo en el navegador. */
export class OfflineConnection implements GameConnection {
  readonly mode = 'offline' as const;
  private sim: DungeonSimulation | null = null;
  private handlers: ConnectionHandlers | null = null;
  private timer: number | undefined;
  private readonly playerId = 'local-player';

  constructor(private readonly mapData: DungeonMapData = TEST_DUNGEON) {}

  serverNow(): number {
    return performance.now();
  }

  connect(join: JoinRequest, handlers: ConnectionHandlers): void {
    this.handlers = handlers;
    const sim = new DungeonSimulation(this.mapData, { now: this.serverNow() });
    this.sim = sim;
    sim.addPlayer(this.playerId, join.name, join.characterClass);
    handlers.onStatus('connected');
    handlers.onWelcome(this.playerId, this.mapData, sim.snapshot(), { dungeonId: null, validationRun: false, account: null, party: null }, false);
    this.flush();
    this.timer = window.setInterval(() => {
      sim.update(this.serverNow());
      this.flush();
    }, TICK_MS);
  }

  send(cmd: PlayerCommand): void {
    if (!this.sim) return;
    this.sim.handleCommand(this.playerId, cmd, this.serverNow());
    this.flush();
  }

  private flush(): void {
    if (!this.sim || !this.handlers) return;
    const events = this.sim.drainEvents();
    if (this.sim.consumeDirty()) this.handlers.onState(this.sim.snapshot());
    if (events.length > 0) this.handlers.onEvents(events);
  }

  dispose(): void {
    window.clearInterval(this.timer);
    this.sim = null;
  }
}
