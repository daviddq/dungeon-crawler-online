// Notifications to the server owner when someone enters a dungeon, so they
// can connect and play with that person. Channel: Telegram bot.
//
// - Batches: the first join opens a `batchMs` window; everything that joins
//   during it goes out in a single message.
// - Cools down: the same player in the same room does not notify again until
//   `cooldownMs` has passed (reconnections, page reloads).
// - Ignores: accounts in `ignoreAccounts` (the owner) do not notify, and neither
//   does a room that one of those accounts is already in.

/** A player has just joined a public room. */
export interface JoinNotice {
  roomId: string;
  /** null = the test crypt. */
  dungeonId: string | null;
  dungeonTitle: string;
  playerName: string;
  /** Username if they joined with a session; null if a guest. */
  accountName: string | null;
}

/** Current state of a room, queried when sending the notification. */
export interface RoomPresence {
  players: number;
  maxPlayers: number;
  /** Usernames of the logged-in players inside. */
  accounts: string[];
}

export interface JoinNotifierOptions {
  send(text: string): Promise<void>;
  /** Room state, or null if it no longer exists. */
  presence(roomId: string): RoomPresence | null;
  /** Base URL of the web client (may carry parameters, e.g. `?mode=online`). */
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
  /** player key → display name */
  players: Map<string, string>;
}

export class JoinNotifier {
  private readonly ignored: Set<string>;
  private readonly pending = new Map<string, PendingRoom>();
  /** `room|player` → time of the last notification sent */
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
    room.players.set(playerKey, n.accountName ?? `${n.playerName} (guest)`);
    this.timer ??= this.setTimer(() => void this.flush(), this.opts.batchMs);
  }

  /** Sends what has accumulated. Called by the timer; public for tests. */
  async flush(): Promise<void> {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    const now = this.now();
    const blocks: string[] = [];
    for (const [roomId, room] of this.pending) {
      const p = this.opts.presence(roomId);
      // Empty room (they already left) or I'm already inside: nobody to notify.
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
      console.warn('[notify] Could not send the notification:', err instanceof Error ? err.message : err);
    }
  }

  dispose(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.pending.clear();
  }

  private format(room: PendingRoom, p: RoomPresence): string {
    const names = [...room.players.values()].map((n) => `<b>${escapeHtml(n)}</b>`);
    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    const verb = 'joined';
    return [
      `🗝️ ${who} ${verb} <b>${escapeHtml(room.dungeonTitle)}</b> · ${p.players}/${p.maxPlayers} players`,
      `Join: ${escapeHtml(buildJoinUrl(this.opts.clientUrl, room.dungeonId))}`,
    ].join('\n');
  }
}

/** Link that opens the client with the dungeon already selected (`?dungeon=<id>`). */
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
  /** Bot API base; only changed for local testing. */
  apiUrl: string;
}

/** Returns a function that sends an HTML message to the configured chat. */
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
    // The URL is never logged: it carries the token.
    const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!res.ok || !body?.ok) throw new Error(`Telegram ${res.status}: ${body?.description ?? 'invalid response'}`);
  };
}
