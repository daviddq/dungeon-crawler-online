// From the menu to the game: generates the textures while the player chooses,
// opens the connection and creates the game.
import { loadSession } from '../net/api';
import type { GameConnection, JoinRequest } from '../net/connection';
import { OfflineConnection } from '../net/offline';
import { OnlineConnection } from '../net/online';
import { Game } from '../game/Game';
import { loadKeyScheme } from '../game/controls';
import { createDungeonMaterials, type Quality } from '../render/textures';
import { $, setStatus } from './dom';
import { editorTestMap, mode } from './prefs';

export interface Destination {
  /** '' = the official crypt. */
  dungeonId: string;
  /** Without it, a public instance; 'new' opens a private party; a code joins one. */
  party?: string;
}

export class Launcher {
  private materials: ReturnType<typeof createDungeonMaterials>;
  private materialsGen = 0;
  private texturesReady = false;
  private launching = false;

  constructor(
    private readonly serverUrl: string,
    quality: Quality,
    /** The first connection failed: the player stays in the menu. */
    private readonly onFailed: (message: string) => void,
  ) {
    this.materials = this.loadMaterials(quality);
  }

  setQuality(q: Quality): void {
    this.materials = this.loadMaterials(q);
  }

  private loadMaterials(q: Quality): ReturnType<typeof createDungeonMaterials> {
    const gen = ++this.materialsGen;
    this.texturesReady = false;
    return createDungeonMaterials(q, (done, total) => {
      if (gen !== this.materialsGen) return;
      this.texturesReady = done === total;
      // Only matters to someone who has already pressed “Enter” and is waiting.
      if (this.launching && !this.texturesReady) setStatus(`Carving the stone… ${done}/${total}`);
    });
  }

  async start(join: JoinRequest, to: Destination): Promise<void> {
    if (this.launching) return;
    this.launching = true;
    const screen = $('start-screen');
    screen.inert = true;
    if (!this.texturesReady) setStatus('Carving the stone…');
    const materials = await this.materials;
    setStatus(mode === 'online' ? 'Connecting…' : '');
    const session = loadSession();
    const connection: GameConnection =
      mode === 'online'
        ? new OnlineConnection(this.serverUrl, {
            ...(session ? { token: session.token } : {}),
            ...(to.dungeonId ? { dungeonId: to.dungeonId } : {}),
            ...(to.party ? { party: to.party } : {}),
          })
        : new OfflineConnection(editorTestMap ?? undefined);
    let settled = false;
    const game = new Game(
      $<HTMLCanvasElement>('scene'),
      connection,
      join,
      (s, detail) => {
        if (settled) return;
        if (s === 'connected') {
          settled = true;
          screen.hidden = true;
        } else if (s === 'error' || s === 'disconnected') {
          settled = true;
          game.dispose();
          this.launching = false;
          screen.inert = false;
          this.onFailed(detail ?? 'Could not enter. Try again in a moment.');
        }
      },
      loadKeyScheme(),
      materials,
    );
    game.start();
    // Development only: console access for debugging (window.__game).
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
  }
}
