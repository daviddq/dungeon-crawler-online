// Configuration. Loads the .env at the monorepo root (if present) without dependencies.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

/** Number >= 0 from an environment variable, or the default. */
function nonNegative(value: string | undefined, fallback: number): number {
  const n = Number(value?.trim() || NaN);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const defaultPgliteDir = fileURLToPath(new URL('../../../.data/pglite', import.meta.url));

export const config = {
  port: Number(process.env.PORT ?? 2567),
  /** Real PostgreSQL (production). Without it PGlite is used. */
  databaseUrl: process.env.DATABASE_URL?.trim() || null,
  /** PGlite folder, or "memory" for an ephemeral database. */
  pgliteDir: process.env.PGLITE_DIR?.trim() || defaultPgliteDir,
  /** Allowed origins for the HTTP API (CORS), comma-separated; "*" = any. */
  corsOrigins: (process.env.CORS_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean),
  maxPlayersPerRoom: 4,
  /** Users with moderation permissions, comma-separated. */
  adminAccounts: (process.env.ADMIN_ACCOUNTS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Minutes without sending commands before a player is kicked. 0 = never. */
  idleTimeoutMinutes: nonNegative(process.env.IDLE_TIMEOUT_MINUTES, 15),
  /** Seconds a player whose connection dropped is held. 0 = none. */
  reconnectGraceSeconds: nonNegative(process.env.RECONNECT_GRACE_SECONDS, 60),
  /** Telegram notifications when someone joins a room. Disabled without a token or chat. */
  notify: {
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || null,
    telegramChatId: process.env.TELEGRAM_CHAT_ID?.trim() || null,
    telegramApiUrl: process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org',
    /** Client URL for the "Join" link. */
    clientUrl: process.env.CLIENT_URL?.trim() || 'https://dungeons.daviddiaz.es',
    /** Accounts that do not trigger a notification on join (the owner), comma-separated. */
    ignoreAccounts: (process.env.NOTIFY_IGNORE_ACCOUNTS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    batchSeconds: nonNegative(process.env.NOTIFY_BATCH_SECONDS, 20),
    cooldownMinutes: nonNegative(process.env.NOTIFY_COOLDOWN_MINUTES, 30),
  },
};
