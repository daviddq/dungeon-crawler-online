import {
  DungeonSimulation,
  generateWorld,
  OFFICIAL_CRYPT_TILE,
  TEST_DUNGEON,
  TICK_MS,
  worldTile,
  type DungeonMapData,
  type PlayerCommand,
  type WorldPlot,
} from '@dungeon/shared';
import type { ConnectionHandlers, GameConnection, JoinRequest } from './connection';

/** MODO_OFFLINE: la misma simulación del servidor, corriendo en el navegador. */
export class OfflineConnection implements GameConnection {
  readonly mode = 'offline' as const;
  private sim: DungeonSimulation | null = null;
  private handlers: ConnectionHandlers | null = null;
  private timer: number | undefined;
  private readonly playerId = 'local-player';

  /** Sin mapa: la cripta de pruebas. Un mapa del editor no tiene parcela. */
  constructor(private readonly mapData: DungeonMapData = TEST_DUNGEON) {}

  /** La cripta está en el centro del mundo; su bioma sale del mismo generador que siembra el servidor. */
  private plot(): WorldPlot | null {
    if (this.mapData !== TEST_DUNGEON) return null;
    const tile = worldTile(generateWorld(), OFFICIAL_CRYPT_TILE.x, OFFICIAL_CRYPT_TILE.y);
    return tile ? { ...OFFICIAL_CRYPT_TILE, biome: tile.biome } : null;
  }

  serverNow(): number {
    return performance.now();
  }

  connect(join: JoinRequest, handlers: ConnectionHandlers): void {
    this.handlers = handlers;
    const sim = new DungeonSimulation(this.mapData, { now: this.serverNow() });
    this.sim = sim;
    sim.addPlayer(this.playerId, join.name, join.characterClass);
    handlers.onStatus('connected');
    handlers.onWelcome(this.playerId, this.mapData, sim.snapshot(), { dungeonId: null, validationRun: false, account: null, party: null, plot: this.plot() }, false);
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
