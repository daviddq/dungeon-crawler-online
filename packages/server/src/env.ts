// Configuración. Carga el .env de la raíz del monorepo (si existe) sin dependencias.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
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
};
