// Instancias de mazmorra. Cada mazmorra jugable (la cripta de pruebas y cada
// publicada) puede tener varias instancias, cada una con su simulación y hasta
// `maxPlayers` jugadores:
// - públicas: quien entra sin grupo va a la pública con sitio más llena, o a
//   una nueva si todas están llenas;
// - privadas: `party: 'new'` crea una con código de invitación; con ese código
//   entran los demás.
// Los borradores tienen además una sala privada de validación por autor.
import { randomInt } from 'node:crypto';
import { OFFICIAL_CRYPT_TILE, PARTY_CODE_ALPHABET, PARTY_CODE_LENGTH, TEST_DUNGEON, type DungeonMapData, type WorldPlot } from '@dungeon/shared';
import type { Account, DungeonRecord, Repository } from './db/repository.js';
import type { JoinNotice, RoomPresence } from './notify.js';
import { Room, type RoomHooks, type RoomOptions } from './Room.js';

export const MAX_ROOMS = 50;
export const MODERATED_MESSAGE = 'Esa mazmorra ha sido retirada por moderación.';

export interface RoomManagerOptions {
  /** Alguien ha entrado en una instancia pública (nunca privadas ni validaciones). */
  onPlayerJoined?(notice: JoinNotice): void;
  /** Expulsa a quien pase este tiempo sin enviar órdenes, en todas las salas. 0 = nunca. */
  idleMs?: number;
  /** Tiempo que se guarda a un jugador desconectado por si vuelve. 0 = nada. */
  reconnectGraceMs?: number;
}

/** Qué grupo pide el JOIN: ninguno (pública), uno nuevo o uno existente por código. */
export type PartyRequest = undefined | 'new' | string;

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  /** Código de invitación → instancia privada. */
  private readonly parties = new Map<string, Room>();
  private nextInstance = 1;

  constructor(
    private readonly repo: Repository,
    private readonly maxPlayers: number,
    private readonly options: RoomManagerOptions = {},
  ) {}

  /** Estado de una sala para los avisos, o null si ya no existe. */
  presence(roomId: string): RoomPresence | null {
    const room = this.rooms.get(roomId);
    return room ? { players: room.size, maxPlayers: room.maxPlayers, accounts: room.accountNames } : null;
  }

  get playerCount(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.size;
    return n;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  /** Instancias abiertas de una mazmorra (null = cripta), validaciones aparte. */
  instancesOf(dungeonId: string | null): Room[] {
    return [...this.rooms.values()].filter((r) => r.info.dungeonId === dungeonId && !r.info.validationRun);
  }

  /** La sala que guarda al jugador de ese token de reanudación, si alguna. */
  findResumable(token: string): Room | null {
    for (const room of this.rooms.values()) if (room.hasResumeToken(token)) return room;
    return null;
  }

  async open(dungeonId: string | undefined, account: Account | null, party?: PartyRequest): Promise<Room | { error: string }> {
    const room = await this.openRoom(dungeonId, account, party);
    if ('error' in room) return room;
    // La salida lleva a la parcela de la mazmorra: se consulta en cada entrada
    // porque el autor puede moverla mientras la instancia sigue abierta.
    room.setPlot(await this.plotOf(room.info.dungeonId).catch(logDbErrorNull));
    return room;
  }

  /** Parcela y bioma de una mazmorra (null = la cripta, en el centro del mundo). */
  private async plotOf(dungeonId: string | null): Promise<WorldPlot | null> {
    const at = dungeonId ? await this.repo.getDungeonPlot(dungeonId) : OFFICIAL_CRYPT_TILE;
    if (!at) return null;
    const biome = await this.repo.getWorldBiome(at.x, at.y);
    return biome ? { x: at.x, y: at.y, biome } : null;
  }

  private async openRoom(dungeonId: string | undefined, account: Account | null, party?: PartyRequest): Promise<Room | { error: string }> {
    let rec: DungeonRecord | null = null;
    if (dungeonId) {
      rec = await this.repo.getDungeon(dungeonId);
      if (!rec) return { error: 'Esa mazmorra no existe.' };
      if (rec.moderatedAt) return { error: MODERATED_MESSAGE };
      if (!rec.isValidated) return this.openValidation(rec, account);
    }
    const key = rec?.id ?? null;

    if (party && party !== 'new') {
      const room = this.parties.get(party);
      if (!room) return { error: 'Ese grupo ya no existe: pide un código nuevo o entra sin grupo.' };
      if (room.info.dungeonId !== key) return { error: 'Ese código de grupo es de otra mazmorra.' };
      if (room.isFull()) return { error: `El grupo está lleno (máx. ${room.maxPlayers} jugadores).` };
      return room;
    }

    if (party !== 'new') {
      // Pública: la que tenga sitio y más gente, para que los jugadores coincidan.
      const open = this.instancesOf(key)
        .filter((r) => r.info.party === null && !r.isFull())
        .sort((a, b) => b.size - a.size)[0];
      if (open) return open;
    }

    if (this.rooms.size >= MAX_ROOMS) return { error: 'El servidor está lleno. Prueba más tarde.' };
    return this.createInstance(rec, party === 'new' ? this.newPartyCode() : null);
  }

  /** Echa a todos de las salas de una mazmorra (p. ej., retirada por moderación). */
  closeDungeon(dungeonId: string, message = MODERATED_MESSAGE): void {
    const rooms = [...this.rooms.values()].filter((r) => r.info.dungeonId === dungeonId);
    for (const room of rooms) room.closeAll(message);
  }

  private createInstance(rec: DungeonRecord | null, party: string | null): Room {
    const map: DungeonMapData = rec?.map ?? TEST_DUNGEON;
    const id = `${rec ? `d:${rec.id}` : 'crypt'}#${this.nextInstance++}`;
    const hooks: RoomHooks = {
      onEmpty: (r) => {
        this.rooms.delete(r.id);
        if (r.info.party) this.parties.delete(r.info.party);
      },
    };
    // Los avisos invitan a unirse: solo tienen sentido en instancias públicas.
    if (party === null) {
      hooks.onJoin = (room, playerName, account) =>
        this.options.onPlayerJoined?.({
          roomId: room.id,
          dungeonId: rec?.id ?? null,
          dungeonTitle: rec?.title ?? map.name,
          playerName,
          accountName: account?.username ?? null,
        });
    }
    if (rec) {
      hooks.onCleared = () => void this.repo.incrementStat(rec.id, 'clear').catch(logDbError);
      hooks.onPlayerDeath = () => void this.repo.incrementStat(rec.id, 'death').catch(logDbError);
    }
    const room = new Room(id, map, this.maxPlayers, { dungeonId: rec?.id ?? null, validationRun: false, party }, hooks, this.roomOptions);
    this.rooms.set(id, room);
    if (party) this.parties.set(party, room);
    return room;
  }

  /** Borrador: solo su autor, a solas (regla anti-troll: debe superarla él). */
  private openValidation(rec: DungeonRecord, account: Account | null): Room | { error: string } {
    if (!account || account.id !== rec.ownerId) return { error: 'Esa mazmorra aún no está publicada.' };
    const key = `v:${rec.id}:${account.id}`;
    const existing = this.rooms.get(key);
    if (existing) return existing; // isFull() la rechazará: un solo jugador.
    if (this.rooms.size >= MAX_ROOMS) return { error: 'El servidor está lleno. Prueba más tarde.' };
    const room = new Room(key, rec.map, 1, { dungeonId: rec.id, validationRun: true, party: null }, {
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

  private newPartyCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < PARTY_CODE_LENGTH; i++) code += PARTY_CODE_ALPHABET[randomInt(PARTY_CODE_ALPHABET.length)];
      if (!this.parties.has(code)) return code;
    }
  }

  private get roomOptions(): RoomOptions {
    return { idleMs: this.options.idleMs ?? 0, reconnectGraceMs: this.options.reconnectGraceMs ?? 0 };
  }
}

function logDbError(err: unknown): void {
  console.warn('[db]', err instanceof Error ? err.message : err);
}

function logDbErrorNull(err: unknown): null {
  logDbError(err);
  return null;
}
