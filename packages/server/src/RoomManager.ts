// Dungeon instances. Each playable dungeon (the test crypt and each published
// one) can have several instances, each with its own simulation and up to
// `maxPlayers` players:
// - public: whoever joins without a party goes to the fullest public instance
//   with space, or to a new one if all are full;
// - private: `party: 'new'` creates one with an invite code; the others join
//   with that code.
// Drafts also have a private validation room per author.
import { randomInt } from 'node:crypto';
import { OFFICIAL_CRYPT_TILE, PARTY_CODE_ALPHABET, PARTY_CODE_LENGTH, TEST_DUNGEON, type DungeonMapData, type WorldPlot } from '@dungeon/shared';
import type { Account, DungeonRecord, Repository } from './db/repository.js';
import type { JoinNotice, RoomPresence } from './notify.js';
import { Room, type RoomHooks, type RoomOptions } from './Room.js';

export const MAX_ROOMS = 50;
export const MODERATED_MESSAGE = 'That dungeon has been removed by moderation.';

export interface RoomManagerOptions {
  /** Someone has joined a public instance (never private ones or validation runs). */
  onPlayerJoined?(notice: JoinNotice): void;
  /** Kicks anyone who goes this long without sending commands, in all rooms. 0 = never. */
  idleMs?: number;
  /** How long a disconnected player is held in case they return. 0 = none. */
  reconnectGraceMs?: number;
}

/** Which party the JOIN asks for: none (public), a new one, or an existing one by code. */
export type PartyRequest = undefined | 'new' | string;

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  /** Invite code → private instance. */
  private readonly parties = new Map<string, Room>();
  private nextInstance = 1;

  constructor(
    private readonly repo: Repository,
    private readonly maxPlayers: number,
    private readonly options: RoomManagerOptions = {},
  ) {}

  /** Room state for notifications, or null if it no longer exists. */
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

  /** Open instances of a dungeon (null = crypt), validation runs excluded. */
  instancesOf(dungeonId: string | null): Room[] {
    return [...this.rooms.values()].filter((r) => r.info.dungeonId === dungeonId && !r.info.validationRun);
  }

  /** The room holding the player with that resume token, if any. */
  findResumable(token: string): Room | null {
    for (const room of this.rooms.values()) if (room.hasResumeToken(token)) return room;
    return null;
  }

  async open(dungeonId: string | undefined, account: Account | null, party?: PartyRequest): Promise<Room | { error: string }> {
    const room = await this.openRoom(dungeonId, account, party);
    if ('error' in room) return room;
    // The exit leads to the dungeon's plot: it is queried on every join
    // because the author may move it while the instance is still open.
    room.setPlot(await this.plotOf(room.info.dungeonId).catch(logDbErrorNull));
    return room;
  }

  /** Plot and biome of a dungeon (null = the crypt, at the center of the world). */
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
      if (!rec) return { error: 'That dungeon does not exist.' };
      if (rec.moderatedAt) return { error: MODERATED_MESSAGE };
      if (!rec.isValidated) return this.openValidation(rec, account);
    }
    const key = rec?.id ?? null;

    if (party && party !== 'new') {
      const room = this.parties.get(party);
      if (!room) return { error: 'That party no longer exists: ask for a new code or join without a party.' };
      if (room.info.dungeonId !== key) return { error: 'That party code belongs to another dungeon.' };
      if (room.isFull()) return { error: `The party is full (max ${room.maxPlayers} players).` };
      return room;
    }

    if (party !== 'new') {
      // Public: the one with space and the most people, so players meet.
      const open = this.instancesOf(key)
        .filter((r) => r.info.party === null && !r.isFull())
        .sort((a, b) => b.size - a.size)[0];
      if (open) return open;
    }

    if (this.rooms.size >= MAX_ROOMS) return { error: 'The server is full. Try again later.' };
    return this.createInstance(rec, party === 'new' ? this.newPartyCode() : null);
  }

  /** Kicks everyone out of a dungeon's rooms (e.g. removed by moderation). */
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
    // Notifications invite people to join: they only make sense for public instances.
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

  /** Draft: only its author, alone (anti-troll rule: they must clear it themselves). */
  private openValidation(rec: DungeonRecord, account: Account | null): Room | { error: string } {
    if (!account || account.id !== rec.ownerId) return { error: 'That dungeon is not published yet.' };
    const key = `v:${rec.id}:${account.id}`;
    const existing = this.rooms.get(key);
    if (existing) return existing; // isFull() will reject it: a single player.
    if (this.rooms.size >= MAX_ROOMS) return { error: 'The server is full. Try again later.' };
    const room = new Room(key, rec.map, 1, { dungeonId: rec.id, validationRun: true, party: null }, {
      onCleared: (r, accountId) => {
        if (accountId !== rec.ownerId) return;
        this.repo
          .markValidated(rec.id, rec.revision)
          .then((ok) =>
            r.announce(
              ok
                ? 'Dungeon validated! It is now published for everyone.'
                : 'The dungeon has changed since you joined: join again to validate it.',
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
