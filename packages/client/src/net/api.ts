// Cliente de la API HTTP del servidor (cuentas y mazmorras) + sesión local.
import type { DungeonIssue, DungeonMapData, WorldData } from '@dungeon/shared';
import { httpBaseFromWs } from './config';

export interface Session {
  token: string;
  username: string;
  /** Puede moderar mazmorras (lo dice el servidor en /api/me). */
  isAdmin?: boolean;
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
  /** Retirada por moderación: no se lista ni se juega. */
  moderatedAt: string | null;
  moderationReason: string | null;
  /** Parcela del mundo que ocupa (null = sin parcela). */
  tileX: number | null;
  tileY: number | null;
}

export interface DungeonRecord extends DungeonSummary {
  map: DungeonMapData;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues: DungeonIssue[] = [],
  ) {
    super(message);
  }
}

const SESSION_KEY = 'dungeon.session';

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return s && typeof s.token === 'string' && typeof s.username === 'string' ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null): void {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* sin almacenamiento: la sesión dura lo que la pestaña */
  }
  window.dispatchEvent(new CustomEvent('dungeon:session', { detail: s }));
}

export class ApiClient {
  readonly base: string;

  constructor(serverWsUrl: string) {
    this.base = httpBaseFromWs(serverWsUrl);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const session = loadSession();
    let res: Response;
    try {
      res = await fetch(this.base + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(session ? { authorization: `Bearer ${session.token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ApiError(0, `No se pudo contactar con el servidor (${this.base}).`);
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string; issues?: DungeonIssue[] } & T;
    if (!res.ok) {
      // Sesión caducada o cerrada en otro sitio.
      if (res.status === 401 && session) saveSession(null);
      throw new ApiError(res.status, data.error ?? `Error ${res.status}`, data.issues ?? []);
    }
    return data;
  }

  async register(username: string, password: string): Promise<Session> {
    const r = await this.request<{ token: string; account: { username: string } }>('POST', '/api/auth/register', { username, password });
    const s = { token: r.token, username: r.account.username };
    saveSession(s);
    return s;
  }

  async login(username: string, password: string): Promise<Session> {
    const r = await this.request<{ token: string; account: { username: string } }>('POST', '/api/auth/login', { username, password });
    const s = { token: r.token, username: r.account.username };
    saveSession(s);
    return s;
  }

  async logout(): Promise<void> {
    try {
      await this.request('POST', '/api/auth/logout', {});
    } finally {
      saveSession(null);
    }
  }

  /** Cambia la contraseña. El servidor cierra las demás sesiones y da una nueva. */
  async changePassword(currentPassword: string, newPassword: string): Promise<Session> {
    const r = await this.request<{ token: string; account: { username: string } }>('POST', '/api/auth/password', { currentPassword, newPassword });
    const s = { token: r.token, username: r.account.username };
    saveSession(s);
    return s;
  }

  /** Borra la cuenta y todas sus mazmorras (no se puede deshacer). */
  async deleteAccount(password: string): Promise<void> {
    await this.request('DELETE', '/api/me', { password });
    saveSession(null);
  }

  /** Comprueba que la sesión guardada sigue viva (la borra si no) y si es de un administrador. */
  async checkSession(): Promise<Session | null> {
    const s = loadSession();
    if (!s) return null;
    try {
      const me = await this.request<{ isAdmin?: boolean }>('GET', '/api/me');
      const current = loadSession();
      if (current && Boolean(current.isAdmin) !== Boolean(me.isAdmin)) {
        current.isAdmin = Boolean(me.isAdmin);
        // Sin evento: es un dato derivado y no cambia quién ha iniciado sesión.
        try {
          localStorage.setItem(SESSION_KEY, JSON.stringify(current));
        } catch {
          /* sin almacenamiento */
        }
      }
      return current;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) return s; // Servidor caído: no la tires.
      return null;
    }
  }

  listPublished = () => this.request<{ dungeons: DungeonSummary[] }>('GET', '/api/dungeons').then((r) => r.dungeons);
  listMine = () => this.request<{ dungeons: DungeonSummary[] }>('GET', '/api/dungeons/mine').then((r) => r.dungeons);
  get = (id: string) => this.request<{ dungeon: DungeonRecord }>('GET', `/api/dungeons/${encodeURIComponent(id)}`).then((r) => r.dungeon);
  create = (map: DungeonMapData) => this.request<{ dungeon: DungeonRecord }>('POST', '/api/dungeons', { map }).then((r) => r.dungeon);
  update = (id: string, map: DungeonMapData) =>
    this.request<{ dungeon: DungeonRecord }>('PUT', `/api/dungeons/${encodeURIComponent(id)}`, { map }).then((r) => r.dungeon);
  remove = (id: string) => this.request<{ ok: true }>('DELETE', `/api/dungeons/${encodeURIComponent(id)}`);

  // Mundo y parcelas.
  getWorld = () => this.request<{ world: WorldData; taken: { x: number; y: number }[] }>('GET', '/api/world');
  setPlot = (id: string, x: number, y: number) =>
    this.request<{ dungeon: DungeonRecord }>('PUT', `/api/dungeons/${encodeURIComponent(id)}/plot`, { x, y }).then((r) => r.dungeon);
  clearPlot = (id: string) =>
    this.request<{ dungeon: DungeonRecord }>('DELETE', `/api/dungeons/${encodeURIComponent(id)}/plot`, {}).then((r) => r.dungeon);

  // Moderación (solo administradores).
  listModerated = () => this.request<{ dungeons: DungeonSummary[] }>('GET', '/api/admin/dungeons').then((r) => r.dungeons);
  unpublish = (id: string, reason: string) =>
    this.request<{ dungeon: DungeonRecord }>('POST', `/api/admin/dungeons/${encodeURIComponent(id)}/unpublish`, { reason }).then((r) => r.dungeon);
  restore = (id: string) =>
    this.request<{ dungeon: DungeonRecord }>('POST', `/api/admin/dungeons/${encodeURIComponent(id)}/restore`, {}).then((r) => r.dungeon);
}
