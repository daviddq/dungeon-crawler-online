// Acceso a datos. Todo el SQL del servidor vive aquí; el resto del código usa
// esta interfaz y nunca toca la base de datos directamente.
import type { DungeonMapData } from '@dungeon/shared';
import type { Db } from './db.js';

export interface Account {
  id: string;
  username: string;
}

export interface DungeonSummary {
  id: string;
  title: string;
  ownerId: string | null;
  ownerName: string | null;
  revision: number;
  isValidated: boolean;
  width: number;
  height: number;
  clearCount: number;
  deathCount: number;
  updatedAt: string;
  /** Retirada por moderación (null = no). */
  moderatedAt: string | null;
  moderationReason: string | null;
}

export interface DungeonRecord extends DungeonSummary {
  map: DungeonMapData;
}

interface DungeonRow {
  id: string;
  title: string;
  owner_id: string | null;
  owner_name: string | null;
  revision: number;
  is_validated: boolean;
  width: number;
  height: number;
  clear_count: number;
  death_count: number;
  updated_at: Date | string;
  moderated_at: Date | string | null;
  moderation_reason: string | null;
  map_data?: DungeonMapData;
}

const SUMMARY_COLUMNS = `d.id, d.title, d.owner_id, a.username as owner_name, d.revision, d.is_validated,
  (d.map_data->>'width')::int as width, (d.map_data->>'height')::int as height,
  d.clear_count, d.death_count, d.updated_at, d.moderated_at, d.moderation_reason`;

function toSummary(r: DungeonRow): DungeonSummary {
  return {
    id: r.id,
    title: r.title,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    revision: r.revision,
    isValidated: r.is_validated,
    width: r.width,
    height: r.height,
    clearCount: r.clear_count,
    deathCount: r.death_count,
    updatedAt: new Date(r.updated_at).toISOString(),
    moderatedAt: r.moderated_at ? new Date(r.moderated_at).toISOString() : null,
    moderationReason: r.moderation_reason,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID_RE.test(v);

export class Repository {
  constructor(readonly db: Db) {}

  // ------------------------------------------------------------- cuentas
  async createAccount(username: string, passwordHash: string): Promise<Account | null> {
    const rows = await this.db.query<Account>(
      `insert into accounts (username, password_hash) values ($1, $2)
       on conflict do nothing returning id, username`,
      [username, passwordHash],
    );
    return rows[0] ?? null;
  }

  async findAccountForLogin(username: string): Promise<(Account & { passwordHash: string }) | null> {
    const rows = await this.db.query<{ id: string; username: string; password_hash: string }>(
      'select id, username, password_hash from accounts where lower(username) = lower($1)',
      [username],
    );
    const r = rows[0];
    return r ? { id: r.id, username: r.username, passwordHash: r.password_hash } : null;
  }

  async getPasswordHash(accountId: string): Promise<string | null> {
    const rows = await this.db.query<{ password_hash: string }>('select password_hash from accounts where id = $1', [accountId]);
    return rows[0]?.password_hash ?? null;
  }

  async updatePassword(accountId: string, passwordHash: string): Promise<void> {
    await this.db.query('update accounts set password_hash = $2 where id = $1', [accountId, passwordHash]);
  }

  /** Borra la cuenta y, en cascada, sus sesiones, personajes y mazmorras. */
  async deleteAccount(accountId: string): Promise<boolean> {
    const rows = await this.db.query<{ id: string }>('delete from accounts where id = $1 returning id', [accountId]);
    return rows.length > 0;
  }

  // ------------------------------------------------------------- sesiones
  async createSession(tokenHash: string, accountId: string, ttlMs: number): Promise<void> {
    await this.db.query(
      `insert into sessions (token_hash, account_id, expires_at) values ($1, $2, now() + ($3 || ' milliseconds')::interval)`,
      [tokenHash, accountId, String(ttlMs)],
    );
  }

  async findSessionAccount(tokenHash: string): Promise<Account | null> {
    const rows = await this.db.query<Account>(
      `select a.id, a.username from sessions s join accounts a on a.id = s.account_id
       where s.token_hash = $1 and s.expires_at > now()`,
      [tokenHash],
    );
    return rows[0] ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.query('delete from sessions where token_hash = $1', [tokenHash]);
  }

  /** Cierra todas las sesiones de una cuenta (p. ej., tras cambiar la contraseña). */
  async deleteSessionsForAccount(accountId: string): Promise<void> {
    await this.db.query('delete from sessions where account_id = $1', [accountId]);
  }

  async deleteExpiredSessions(): Promise<void> {
    await this.db.query('delete from sessions where expires_at <= now()');
  }

  // ------------------------------------------------------------- mazmorras
  async listPublishedDungeons(limit = 100): Promise<DungeonSummary[]> {
    const rows = await this.db.query<DungeonRow>(
      `select ${SUMMARY_COLUMNS} from dungeons d left join accounts a on a.id = d.owner_id
       where d.is_validated and d.moderated_at is null and (d.expires_at is null or d.expires_at > now())
       order by d.updated_at desc limit $1`,
      [limit],
    );
    return rows.map(toSummary);
  }

  async listDungeonsByOwner(ownerId: string): Promise<DungeonSummary[]> {
    const rows = await this.db.query<DungeonRow>(
      `select ${SUMMARY_COLUMNS} from dungeons d left join accounts a on a.id = d.owner_id
       where d.owner_id = $1 order by d.updated_at desc`,
      [ownerId],
    );
    return rows.map(toSummary);
  }

  async countDungeonsByOwner(ownerId: string): Promise<number> {
    const rows = await this.db.query<{ n: number }>('select count(*)::int as n from dungeons where owner_id = $1', [ownerId]);
    return rows[0]?.n ?? 0;
  }

  async getDungeon(id: string): Promise<DungeonRecord | null> {
    if (!isUuid(id)) return null;
    const rows = await this.db.query<DungeonRow>(
      `select ${SUMMARY_COLUMNS}, d.map_data from dungeons d left join accounts a on a.id = d.owner_id where d.id = $1`,
      [id],
    );
    const r = rows[0];
    return r ? { ...toSummary(r), map: r.map_data as DungeonMapData } : null;
  }

  async createDungeon(ownerId: string, map: DungeonMapData): Promise<DungeonRecord> {
    const rows = await this.db.query<{ id: string }>(
      'insert into dungeons (owner_id, title, map_data) values ($1, $2, $3) returning id',
      [ownerId, map.name, JSON.stringify(map)],
    );
    return (await this.getDungeon((rows[0] as { id: string }).id)) as DungeonRecord;
  }

  /** Actualiza si `ownerId` es el dueño. Cambiar el mapa despublica (trigger). */
  async updateDungeon(id: string, ownerId: string, map: DungeonMapData): Promise<DungeonRecord | null> {
    if (!isUuid(id)) return null;
    const rows = await this.db.query<{ id: string }>(
      'update dungeons set title = $3, map_data = $4 where id = $1 and owner_id = $2 returning id',
      [id, ownerId, map.name, JSON.stringify(map)],
    );
    return rows[0] ? this.getDungeon(id) : null;
  }

  async deleteDungeon(id: string, ownerId: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const rows = await this.db.query<{ id: string }>('delete from dungeons where id = $1 and owner_id = $2 returning id', [id, ownerId]);
    return rows.length > 0;
  }

  /**
   * Publica la mazmorra si sigue en la revisión que se jugó (si el autor la
   * editó mientras tanto, la validación no cuenta). Devuelve si se publicó.
   */
  async markValidated(id: string, revision: number): Promise<boolean> {
    const rows = await this.db.query<{ id: string }>(
      'update dungeons set is_validated = true where id = $1 and revision = $2 and not is_validated returning id',
      [id, revision],
    );
    return rows.length > 0;
  }

  /** Mazmorras retiradas por moderación, las últimas primero. */
  async listModeratedDungeons(limit = 100): Promise<DungeonSummary[]> {
    const rows = await this.db.query<DungeonRow>(
      `select ${SUMMARY_COLUMNS} from dungeons d left join accounts a on a.id = d.owner_id
       where d.moderated_at is not null order by d.moderated_at desc limit $1`,
      [limit],
    );
    return rows.map(toSummary);
  }

  /** Retira (`reason` texto) o restaura (`reason` null) una mazmorra. Devuelve si existe. */
  async setModeration(id: string, reason: string | null): Promise<boolean> {
    if (!isUuid(id)) return false;
    const rows = await this.db.query<{ id: string }>(
      reason === null
        ? 'update dungeons set moderated_at = null, moderation_reason = null where id = $1 returning id'
        : 'update dungeons set moderated_at = now(), moderation_reason = $2 where id = $1 returning id',
      reason === null ? [id] : [id, reason],
    );
    return rows.length > 0;
  }

  async incrementStat(id: string, stat: 'clear' | 'death'): Promise<void> {
    const column = stat === 'clear' ? 'clear_count' : 'death_count';
    await this.db.query(`update dungeons set ${column} = ${column} + 1 where id = $1`, [id]);
  }
}
