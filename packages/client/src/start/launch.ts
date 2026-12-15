// Del menú al juego: genera las texturas mientras el jugador elige, abre la
// conexión y crea la partida.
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
  /** '' = la cripta oficial. */
  dungeonId: string;
  /** Sin él, instancia pública; 'new' abre un grupo privado; un código se une a uno. */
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
    /** La primera conexión ha fallado: el jugador sigue en el menú. */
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
      // Solo interesa a quien ya ha pulsado «Entrar» y está esperando.
      if (this.launching && !this.texturesReady) setStatus(`Tallando la piedra… ${done}/${total}`);
    });
  }

  async start(join: JoinRequest, to: Destination): Promise<void> {
    if (this.launching) return;
    this.launching = true;
    const screen = $('start-screen');
    screen.inert = true;
    if (!this.texturesReady) setStatus('Tallando la piedra…');
    const materials = await this.materials;
    setStatus(mode === 'online' ? 'Conectando…' : '');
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
          this.onFailed(detail ?? 'No se pudo entrar. Prueba otra vez en un momento.');
        }
      },
      loadKeyScheme(),
      materials,
    );
    game.start();
    // Solo en desarrollo: acceso desde la consola para depurar (window.__game).
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
  }
}
