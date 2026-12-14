// Avisos al dueño del servidor cuando alguien entra en una mazmorra, para que
// pueda conectarse y jugar con esa persona. Canal: bot de Telegram.
//
// - Agrupa: la primera entrada abre una ventana de `batchMs`; todo lo que entra
//   en ella sale en un único mensaje.
// - Enfría: el mismo jugador en la misma sala no vuelve a avisar hasta pasados
//   `cooldownMs` (reconexiones, recargas de página).
// - Ignora: las cuentas de `ignoreAccounts` (el propio dueño) no avisan, y una
//   sala en la que ya está una de esas cuentas tampoco.

/** Un jugador acaba de entrar en una sala pública. */
export interface JoinNotice {
  roomId: string;
  /** null = la cripta de pruebas. */
  dungeonId: string | null;
  dungeonTitle: string;
  playerName: string;
  /** Nombre de usuario si entró con sesión; null si es invitado. */
  accountName: string | null;
}

/** Estado actual de una sala, consultado al enviar el aviso. */
export interface RoomPresence {
  players: number;
  maxPlayers: number;
  /** Nombres de usuario de los jugadores con sesión que hay dentro. */
  accounts: string[];
}

export interface JoinNotifierOptions {
  send(text: string): Promise<void>;
  /** Estado de la sala, o null si ya no existe. */
  presence(roomId: string): RoomPresence | null;
  /** URL base del cliente web (puede llevar parámetros, p. ej. `?mode=online`). */
  clientUrl: string;
  ignoreAccounts: readonly string[];
  batchMs: number;
  cooldownMs: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface PendingRoom {
  dungeonId: string | null;
  dungeonTitle: string;
  /** clave de jugador → nombre visible */
  players: Map<string, string>;
}

export class JoinNotifier {
  private readonly ignored: Set<string>;
  private readonly pending = new Map<string, PendingRoom>();
  /** `sala|jugador` → instante del último aviso enviado */
  private readonly lastSent = new Map<string, number>();
  private timer: unknown = null;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly opts: JoinNotifierOptions) {
    this.ignored = new Set(opts.ignoreAccounts.map((a) => a.toLowerCase()));
    this.now = opts.now ?? Date.now;
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms).unref());
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  }

  playerJoined(n: JoinNotice): void {
    if (n.accountName && this.ignored.has(n.accountName.toLowerCase())) return;
    const playerKey = n.accountName ? `a:${n.accountName.toLowerCase()}` : `g:${n.playerName.toLowerCase()}`;
    const last = this.lastSent.get(`${n.roomId}|${playerKey}`);
    if (last !== undefined && this.now() - last < this.opts.cooldownMs) return;

    let room = this.pending.get(n.roomId);
    if (!room) {
      room = { dungeonId: n.dungeonId, dungeonTitle: n.dungeonTitle, players: new Map() };
      this.pending.set(n.roomId, room);
    }
    room.players.set(playerKey, n.accountName ?? `${n.playerName} (invitado)`);
    this.timer ??= this.setTimer(() => void this.flush(), this.opts.batchMs);
  }

  /** Envía lo acumulado. Lo llama el temporizador; público para los tests. */
  async flush(): Promise<void> {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    const now = this.now();
    const blocks: string[] = [];
    for (const [roomId, room] of this.pending) {
      const p = this.opts.presence(roomId);
      // Sala vacía (ya se fueron) o ya estoy dentro: no hay a quién avisar.
      if (!p || p.players === 0 || p.accounts.some((a) => this.ignored.has(a.toLowerCase()))) continue;
      for (const key of room.players.keys()) this.lastSent.set(`${roomId}|${key}`, now);
      blocks.push(this.format(room, p));
    }
    this.pending.clear();
    for (const [key, t] of this.lastSent) if (now - t >= this.opts.cooldownMs) this.lastSent.delete(key);
    if (blocks.length === 0) return;
    try {
      await this.opts.send(blocks.join('\n\n'));
    } catch (err) {
      console.warn('[notify] No se pudo enviar el aviso:', err instanceof Error ? err.message : err);
    }
  }

  dispose(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.pending.clear();
  }

  private format(room: PendingRoom, p: RoomPresence): string {
    const names = [...room.players.values()].map((n) => `<b>${escapeHtml(n)}</b>`);
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`;
    const verb = names.length === 1 ? 'ha entrado' : 'han entrado';
    return [
      `🗝️ ${who} ${verb} en <b>${escapeHtml(room.dungeonTitle)}</b> · ${p.players}/${p.maxPlayers} jugadores`,
      `Únete: ${escapeHtml(buildJoinUrl(this.opts.clientUrl, room.dungeonId))}`,
    ].join('\n');
  }
}

/** Enlace que abre el cliente con la mazmorra ya elegida (`?dungeon=<id>`). */
export function buildJoinUrl(clientUrl: string, dungeonId: string | null): string {
  const url = new URL(clientUrl);
  if (dungeonId) url.searchParams.set('dungeon', dungeonId);
  return url.toString();
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  /** Base de la Bot API; solo se cambia para pruebas locales. */
  apiUrl: string;
}

/** Devuelve una función que envía un mensaje HTML al chat configurado. */
export function createTelegramSender(cfg: TelegramConfig): (text: string) => Promise<void> {
  const endpoint = `${cfg.apiUrl.replace(/\/+$/, '')}/bot${cfg.botToken}/sendMessage`;
  return async (text) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // Nunca se registra la URL: lleva el token.
    const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!res.ok || !body?.ok) throw new Error(`Telegram ${res.status}: ${body?.description ?? 'respuesta no válida'}`);
  };
}
