// Carga el .env de la raíz del monorepo (si existe) sin dependencias externas.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export const config = {
  port: Number(process.env.PORT ?? 2567),
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  dungeonId: process.env.DUNGEON_ID?.trim() || null,
  maxPlayersPerRoom: 4,
};
