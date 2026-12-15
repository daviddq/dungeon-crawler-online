// Salas por mazmorra: la cripta de pruebas ("main"), una sala por mazmorra
// publicada y una sala privada por borrador que su autor está validando.
import { TEST_DUNGEON } from '@dungeon/shared';
import type { Account, Repository } from './db/repository.js';
import type { JoinNotice, RoomPresence } from './notify.js';
import { Room, type RoomHooks, type RoomOptions } from './Room.js';

export const MAX_ROOMS = 50;
export const MODERATED_MESSAGE = 'Esa mazmorra ha sido retirada por moderación.';

export interface RoomManagerOptions {
  /** Alguien ha entrado en una sala pública (cripta o mazmorra publicada; nunca validaciones). */
  onPlayerJoined?(notice: JoinNotice): void;
  /** Expulsa a quien pase este tiempo sin enviar órdenes, en todas las salas. 0 = nunca. */
  idleMs?: number;
  /** Tiempo que se guarda a un jugador desconectado por si vuelve. 0 = nada. */
  reconnectGraceMs?: number;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();

  constructor(
    private readonly repo: Repository,
    private readonly maxPlayers: number,
    private readonly options: RoomManagerOptions = {},
  ) {
    this.rooms.set(
      'main',
      new Room('main', TEST_DUNGEON, maxPlayers, { dungeonId: null, validationRun: false }, {
        onJoin: this.joinHook(null, TEST_DUNGEON.name),
      }, this.roomOptions),
    );
  }

  /** Estado de una sala para los avisos, o null si ya no existe. */
  presence(roomId: string): RoomPresence | null {
    const room = this.rooms.get(roomId);
    return room ? { players: room.size, maxPlayers: room.maxPlayers, accounts: room.accountNames } : null;
  }

  private joinHook(dungeonId: string | null, dungeonTitle: string): RoomHooks['onJoin'] {
    return (room, playerName, account) =>
      this.options.onPlayerJoined?.({ roomId: room.id, dungeonId, dungeonTitle, playerName, accountName: account?.username ?? null });
  }

  get playerCount(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.size;
    return n;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  /** La sala que guarda al jugador de ese token de reanudación, si alguna. */
  findResumable(token: string): Room | null {
    for (const room of this.rooms.values()) if (room.hasResumeToken(token)) return room;
    return null;
  }

  async open(dungeonId: string | undefined, account: Account | null): Promise<Room | { error: string }> {
    if (!dungeonId) return this.rooms.get('main') as Room;
    const rec = await this.repo.getDungeon(dungeonId);
    if (!rec) return { error: 'Esa mazmorra no existe.' };
    if (rec.moderatedAt) return { error: MODERATED_MESSAGE };

    if (rec.isValidated) {
      const key = `d:${rec.id}`;
      const existing = this.rooms.get(key);
      if (existing) return existing;
      if (this.rooms.size >= MAX_ROOMS) return { error: 'El servidor está lleno. Prueba más tarde.' };
      const room = new Room(key, rec.map, this.maxPlayers, { dungeonId: rec.id, validationRun: false }, {
        onJoin: this.joinHook(rec.id, rec.title),
        onCleared: () => void this.repo.incrementStat(rec.id, 'clear').catch(logDbError),
        onPlayerDeath: () => void this.repo.incrementStat(rec.id, 'death').catch(logDbError),
        onEmpty: (r) => this.rooms.delete(r.id),
      }, this.roomOptions);
      this.rooms.set(key, room);
      return room;
    }

    // Borrador: solo su autor, a solas (regla anti-troll: debe superarla él).
    if (!account || account.id !== rec.ownerId) return { error: 'Esa mazmorra aún no está publicada.' };
    const key = `v:${rec.id}:${account.id}`;
    const existing = this.rooms.get(key);
    if (existing) return existing; // isFull() la rechazará: un solo jugador.
    if (this.rooms.size >= MAX_ROOMS) return { error: 'El servidor está lleno. Prueba más tarde.' };
    const room = new Room(key, rec.map, 1, { dungeonId: rec.id, validationRun: true }, {
      onCleared: (r, accountId) => {
        if (accountId !== rec.ownerId) return;
        this.repo
          .markValidated(rec.id, rec.revision)
          .then((ok) =>
            r.announce(
              ok
                ? '¡Mazmorra validada! Ya está publicada para todos.'
                : 'La mazmorra ha cambiado desde que entraste: vuelve a entrar para validarla.',
              ok ? 'success' : 'warn',
            ),
          )
          .catch(logDbError);
      },
      onEmpty: (r) => this.rooms.delete(r.id),
    }, this.roomOptions);
    this.rooms.set(key, room);
    return room;
  }

  /** Echa a todos de las salas de una mazmorra (p. ej., retirada por moderación). */
  closeDungeon(dungeonId: string, message = MODERATED_MESSAGE): void {
    const rooms = [...this.rooms.values()].filter((r) => r.info.dungeonId === dungeonId);
    for (const room of rooms) room.closeAll(message);
  }

  private get roomOptions(): RoomOptions {
    return { idleMs: this.options.idleMs ?? 0, reconnectGraceMs: this.options.reconnectGraceMs ?? 0 };
  }
}

function logDbError(err: unknown): void {
  console.warn('[db]', err instanceof Error ? err.message : err);
}
