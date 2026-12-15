// Configuración. Carga el .env de la raíz del monorepo (si existe) sin dependencias.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

/** Número >= 0 de una variable de entorno, o el valor por defecto. */
function nonNegative(value: string | undefined, fallback: number): number {
  const n = Number(value?.trim() || NaN);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const defaultPgliteDir = fileURLToPath(new URL('../../../.data/pglite', import.meta.url));

export const config = {
  port: Number(process.env.PORT ?? 2567),
  /** PostgreSQL real (producción). Sin ella se usa PGlite. */
  databaseUrl: process.env.DATABASE_URL?.trim() || null,
  /** Carpeta de PGlite, o "memory" para una base efímera. */
  pgliteDir: process.env.PGLITE_DIR?.trim() || defaultPgliteDir,
  /** Orígenes permitidos para la API HTTP (CORS), separados por comas; "*" = cualquiera. */
  corsOrigins: (process.env.CORS_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean),
  maxPlayersPerRoom: 4,
  /** Usuarios con permisos de moderación, separados por comas. */
  adminAccounts: (process.env.ADMIN_ACCOUNTS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Minutos sin enviar órdenes antes de expulsar a un jugador. 0 = nunca. */
  idleTimeoutMinutes: nonNegative(process.env.IDLE_TIMEOUT_MINUTES, 15),
  /** Segundos que se guarda a un jugador cuya conexión se ha cortado. 0 = nada. */
  reconnectGraceSeconds: nonNegative(process.env.RECONNECT_GRACE_SECONDS, 60),
  /** Avisos por Telegram cuando alguien entra en una sala. Sin token o chat, desactivados. */
  notify: {
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || null,
    telegramChatId: process.env.TELEGRAM_CHAT_ID?.trim() || null,
    telegramApiUrl: process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org',
    /** URL del cliente para el enlace "Únete". */
    clientUrl: process.env.CLIENT_URL?.trim() || 'https://dungeons.daviddiaz.es',
    /** Cuentas que no avisan al entrar (el dueño), separadas por comas. */
    ignoreAccounts: (process.env.NOTIFY_IGNORE_ACCOUNTS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    batchSeconds: nonNegative(process.env.NOTIFY_BATCH_SECONDS, 20),
    cooldownMinutes: nonNegative(process.env.NOTIFY_COOLDOWN_MINUTES, 30),
  },
};
