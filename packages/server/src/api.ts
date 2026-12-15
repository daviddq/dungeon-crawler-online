// API HTTP (mismo proceso que el WebSocket): cuentas y mazmorras del editor.
// El cliente nunca toca la base de datos; toda la autorización vive aquí.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { hasErrors, lintDungeon, MapValidationError, normalizeDungeonData, validateDungeonData, type DungeonMapData, type WorldData } from '@dungeon/shared';
import {
  hashPassword,
  hashToken,
  isPlausibleToken,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  newSessionToken,
  SESSION_TTL_MS,
  USERNAME_RE,
  verifyPassword,
} from './auth.js';
import type { Account, Repository } from './db/repository.js';

export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_DUNGEONS_PER_ACCOUNT = 20;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Ventana deslizante en memoria por clave (IP + grupo). */
class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  allow(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) this.hits.clear(); // Cota de memoria burda.
    return true;
  }
}

function clientIp(req: IncomingMessage): string {
  // Detrás de Traefik: la última entrada la añade el proxy más cercano.
  const xff = req.headers['x-forwarded-for'];
  const last = (Array.isArray(xff) ? xff.join(',') : (xff ?? '')).split(',').map((s) => s.trim()).filter(Boolean).pop();
  return last ?? req.socket.remoteAddress ?? 'unknown';
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Petición demasiado grande.');
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

/** Valida forma + jugabilidad. Devuelve el mapa limpio o lanza 422 con los problemas. */
function parseMap(raw: unknown): DungeonMapData {
  let map: DungeonMapData;
  try {
    map = normalizeDungeonData(validateDungeonData(raw));
  } catch (err) {
    if (err instanceof MapValidationError) throw new HttpError(422, `Mapa inválido: ${err.message}`);
    throw err;
  }
  const issues = lintDungeon(map);
  if (hasErrors(issues)) throw new HttpError(422, 'El mapa tiene errores.', { issues });
  return map;
}

export interface ApiOptions {
  corsOrigins: string[];
  /** Intentos de registro, login y cambios de cuenta por minuto e IP (10 por defecto). */
  authAttemptsPerMinute?: number;
  /** Usuarios administradores (moderación), sin distinguir mayúsculas. */
  adminAccounts?: string[];
  /** Una mazmorra se acaba de retirar: hay que cerrar sus salas. */
  onDungeonModerated?(dungeonId: string): void;
}

export const MAX_MODERATION_REASON = 200;

export function createApi(repo: Repository, opts: ApiOptions) {
  const authLimiter = new RateLimiter(opts.authAttemptsPerMinute ?? 10, 60_000);
  const writeLimiter = new RateLimiter(60, 60_000);

  const cors = (req: IncomingMessage): Record<string, string> => {
    const origin = req.headers.origin;
    const allowAll = opts.corsOrigins.includes('*');
    const allowed = allowAll ? '*' : origin && opts.corsOrigins.includes(origin) ? origin : null;
    if (!allowed) return {};
    return {
      'access-control-allow-origin': allowed,
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'access-control-max-age': '600',
      ...(allowAll ? {} : { vary: 'Origin' }),
    };
  };

  const bearer = (req: IncomingMessage): string | null => {
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    return isPlausibleToken(token) ? token : null;
  };

  const optionalAccount = async (req: IncomingMessage): Promise<Account | null> => {
    const token = bearer(req);
    return token ? repo.findSessionAccount(hashToken(token)) : null;
  };

  const requireAccount = async (req: IncomingMessage): Promise<Account> => {
    const account = await optionalAccount(req);
    if (!account) throw new HttpError(401, 'Inicia sesión.');
    return account;
  };

  const admins = new Set((opts.adminAccounts ?? []).map((u) => u.toLowerCase()));
  const isAdmin = (account: Account | null) => account !== null && admins.has(account.username.toLowerCase());

  const requireAdmin = async (req: IncomingMessage): Promise<Account> => {
    const account = await requireAccount(req);
    if (!isAdmin(account)) throw new HttpError(403, 'Solo para administradores.');
    return account;
  };

  const issueSession = async (account: Account) => {
    const token = newSessionToken();
    await repo.createSession(hashToken(token), account.id, SESSION_TTL_MS);
    return { token, account };
  };

  const validNewPassword = (password: string) => {
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      throw new HttpError(400, `La contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y ${MAX_PASSWORD_LENGTH} caracteres.`);
    }
  };

  /** Comprueba la contraseña actual de la cuenta (403 si no coincide). */
  const requirePassword = async (account: Account, password: unknown) => {
    const stored = await repo.getPasswordHash(account.id);
    const ok = typeof password === 'string' && password.length <= MAX_PASSWORD_LENGTH && stored !== null && (await verifyPassword(password, stored));
    if (!ok) throw new HttpError(403, 'La contraseña actual no es correcta.');
  };

  const credentials = (body: Record<string, unknown>) => {
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    return { username, password };
  };

  type Handler = (req: IncomingMessage, params: string[]) => Promise<[number, unknown]>;
  let world: WorldData | null = null;
  const routes: [string, RegExp, Handler][] = [
    [
      'POST',
      /^\/api\/auth\/register$/,
      async (req) => {
        if (!authLimiter.allow(`auth:${clientIp(req)}`)) throw new HttpError(429, 'Demasiados intentos. Espera un minuto.');
        const { username, password } = credentials(await readJson(req));
        if (!USERNAME_RE.test(username)) throw new HttpError(400, 'El usuario debe tener 3-20 caracteres: letras, números, _ o -.');
        validNewPassword(password);
        const account = await repo.createAccount(username, await hashPassword(password));
        if (!account) throw new HttpError(409, 'Ese nombre de usuario ya existe.');
        return [201, await issueSession(account)];
      },
    ],
    [
      'POST',
      /^\/api\/auth\/login$/,
      async (req) => {
        if (!authLimiter.allow(`auth:${clientIp(req)}`)) throw new HttpError(429, 'Demasiados intentos. Espera un minuto.');
        const { username, password } = credentials(await readJson(req));
        const found = username && password.length <= MAX_PASSWORD_LENGTH ? await repo.findAccountForLogin(username) : null;
        if (!found || !(await verifyPassword(password, found.passwordHash))) throw new HttpError(401, 'Usuario o contraseña incorrectos.');
        return [200, await issueSession({ id: found.id, username: found.username })];
      },
    ],
    [
      'POST',
      /^\/api\/auth\/logout$/,
      async (req) => {
        const token = bearer(req);
        if (token) await repo.deleteSession(hashToken(token));
        return [200, { ok: true }];
      },
    ],
    [
      'GET',
      /^\/api\/me$/,
      async (req) => {
        const account = await requireAccount(req);
        return [200, { account, isAdmin: isAdmin(account) }];
      },
    ],
    [
      'POST',
      /^\/api\/auth\/password$/,
      async (req) => {
        const account = await requireAccount(req);
        if (!authLimiter.allow(`auth:${clientIp(req)}`)) throw new HttpError(429, 'Demasiados intentos. Espera un minuto.');
        const body = await readJson(req);
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        validNewPassword(newPassword);
        await requirePassword(account, body.currentPassword);
        await repo.updatePassword(account.id, await hashPassword(newPassword));
        // Cierra las demás sesiones (otros dispositivos) y da una nueva a esta.
        await repo.deleteSessionsForAccount(account.id);
        return [200, await issueSession(account)];
      },
    ],
    [
      'DELETE',
      /^\/api\/me$/,
      async (req) => {
        const account = await requireAccount(req);
        if (!authLimiter.allow(`auth:${clientIp(req)}`)) throw new HttpError(429, 'Demasiados intentos. Espera un minuto.');
        await requirePassword(account, (await readJson(req)).password);
        await repo.deleteAccount(account.id);
        return [200, { ok: true }];
      },
    ],
    ['GET', /^\/api\/dungeons$/, async () => [200, { dungeons: await repo.listPublishedDungeons() }]],
    [
      'GET',
      /^\/api\/world$/,
      async () => {
        // El terreno no cambia tras sembrarlo: se lee una vez y se guarda.
        world ??= await repo.getWorldData();
        if (!world) throw new HttpError(503, 'El mundo aún no está sembrado.');
        return [200, { world, taken: await repo.listTakenPlots() }];
      },
    ],
    [
      'PUT',
      /^\/api\/dungeons\/([^/]+)\/plot$/,
      async (req, [id]) => {
        const account = await requireAccount(req);
        if (!writeLimiter.allow(`w:${account.id}`)) throw new HttpError(429, 'Demasiadas peticiones.');
        const body = await readJson(req);
        const { x, y } = body;
        if (!Number.isInteger(x) || !Number.isInteger(y)) throw new HttpError(400, 'Indica la parcela (x, y).');
        const result = await repo.setDungeonPlot(id as string, account.id, x as number, y as number);
        if (result === 'not-found') throw new HttpError(404, 'Esa mazmorra no existe o no es tuya.');
        if (result === 'not-published') throw new HttpError(409, 'Solo una mazmorra publicada puede ocupar una parcela.');
        if (result === 'not-plot') throw new HttpError(400, 'Ahí no hay una parcela.');
        if (result === 'taken') throw new HttpError(409, 'Esa parcela ya está ocupada.');
        return [200, { dungeon: await repo.getDungeon(id as string) }];
      },
    ],
    [
      'DELETE',
      /^\/api\/dungeons\/([^/]+)\/plot$/,
      async (req, [id]) => {
        const account = await requireAccount(req);
        if (!(await repo.clearDungeonPlot(id as string, account.id))) throw new HttpError(404, 'Esa mazmorra no existe o no es tuya.');
        return [200, { dungeon: await repo.getDungeon(id as string) }];
      },
    ],
    [
      'GET',
      /^\/api\/dungeons\/mine$/,
      async (req) => {
        const account = await requireAccount(req);
        return [200, { dungeons: await repo.listDungeonsByOwner(account.id) }];
      },
    ],
    [
      'GET',
      /^\/api\/dungeons\/([^/]+)$/,
      async (req, [id]) => {
        const rec = await repo.getDungeon(id as string);
        if (!rec) throw new HttpError(404, 'Esa mazmorra no existe.');
        if (!rec.isValidated || rec.moderatedAt) {
          // Borradores y retiradas: solo su autor (y los administradores).
          const account = await optionalAccount(req);
          if (account?.id !== rec.ownerId && !isAdmin(account)) throw new HttpError(404, 'Esa mazmorra no existe.');
        }
        return [200, { dungeon: rec }];
      },
    ],
    [
      'POST',
      /^\/api\/dungeons$/,
      async (req) => {
        const account = await requireAccount(req);
        if (!writeLimiter.allow(`w:${account.id}`)) throw new HttpError(429, 'Demasiadas peticiones.');
        const map = parseMap((await readJson(req)).map);
        if ((await repo.countDungeonsByOwner(account.id)) >= MAX_DUNGEONS_PER_ACCOUNT) {
          throw new HttpError(409, `Máximo ${MAX_DUNGEONS_PER_ACCOUNT} mazmorras por cuenta.`);
        }
        return [201, { dungeon: await repo.createDungeon(account.id, map) }];
      },
    ],
    [
      'PUT',
      /^\/api\/dungeons\/([^/]+)$/,
      async (req, [id]) => {
        const account = await requireAccount(req);
        if (!writeLimiter.allow(`w:${account.id}`)) throw new HttpError(429, 'Demasiadas peticiones.');
        const map = parseMap((await readJson(req)).map);
        const rec = await repo.updateDungeon(id as string, account.id, map);
        if (!rec) throw new HttpError(404, 'Esa mazmorra no existe o no es tuya.');
        return [200, { dungeon: rec }];
      },
    ],
    [
      'DELETE',
      /^\/api\/dungeons\/([^/]+)$/,
      async (req, [id]) => {
        const account = await requireAccount(req);
        if (!(await repo.deleteDungeon(id as string, account.id))) throw new HttpError(404, 'Esa mazmorra no existe o no es tuya.');
        return [200, { ok: true }];
      },
    ],
    [
      'GET',
      /^\/api\/admin\/dungeons$/,
      async (req) => {
        await requireAdmin(req);
        return [200, { dungeons: await repo.listModeratedDungeons() }];
      },
    ],
    [
      'POST',
      /^\/api\/admin\/dungeons\/([^/]+)\/unpublish$/,
      async (req, [id]) => {
        const admin = await requireAdmin(req);
        const body = await readJson(req);
        const reason = typeof body.reason === 'string' ? body.reason.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
        if (!reason || reason.length > MAX_MODERATION_REASON) {
          throw new HttpError(400, `Indica el motivo (1-${MAX_MODERATION_REASON} caracteres).`);
        }
        if (!(await repo.setModeration(id as string, reason))) throw new HttpError(404, 'Esa mazmorra no existe.');
        console.log(`[admin] ${admin.username} retira la mazmorra ${id}: ${reason}`);
        opts.onDungeonModerated?.(id as string);
        return [200, { dungeon: await repo.getDungeon(id as string) }];
      },
    ],
    [
      'POST',
      /^\/api\/admin\/dungeons\/([^/]+)\/restore$/,
      async (req, [id]) => {
        const admin = await requireAdmin(req);
        if (!(await repo.setModeration(id as string, null))) throw new HttpError(404, 'Esa mazmorra no existe.');
        console.log(`[admin] ${admin.username} restaura la mazmorra ${id}`);
        return [200, { dungeon: await repo.getDungeon(id as string) }];
      },
    ],
  ];

  /** Atiende /api/*. Devuelve false si la ruta no es de la API. */
  return async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = (req.url ?? '').split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return false;
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(req) };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, headers).end();
      return true;
    }
    let status = 404;
    let body: unknown = { error: 'Ruta desconocida.' };
    try {
      for (const [method, re, handler] of routes) {
        const m = re.exec(path);
        if (!m) continue;
        if (req.method !== method) {
          status = 405;
          body = { error: 'Método no permitido.' };
          continue;
        }
        [status, body] = await handler(req, m.slice(1).map(decodeURIComponent));
        break;
      }
    } catch (err) {
      if (err instanceof HttpError) {
        status = err.status;
        body = { error: err.message, ...err.extra };
      } else {
        console.error('[api] error:', err);
        status = 500;
        body = { error: 'Error interno.' };
      }
    }
    res.writeHead(status, headers).end(JSON.stringify(body));
    return true;
  };
}
