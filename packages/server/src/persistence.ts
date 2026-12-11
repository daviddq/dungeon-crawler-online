// Persistencia en Supabase (opcional: sin credenciales el servidor funciona en memoria).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { validateDungeonData, type DungeonMapData } from '@dungeon/shared';
import { config } from './env.js';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (client) return client;
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  // Service role: solo en el servidor; salta RLS para escribir progreso.
  client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export function persistenceEnabled(): boolean {
  return getSupabase() !== null;
}

/** Carga `map_data` de una mazmorra y lo valida. */
export async function loadDungeonMap(dungeonId: string): Promise<DungeonMapData | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.from('dungeons').select('map_data').eq('id', dungeonId).maybeSingle();
  if (error) throw new Error(`Supabase: ${error.message}`);
  if (!data) return null;
  return validateDungeonData((data as { map_data: unknown }).map_data);
}

/** Incrementa clear_count / death_count (RPC solo para service_role). */
export async function recordDungeonStat(dungeonId: string, stat: 'clear' | 'death'): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  const { error } = await sb.rpc('increment_dungeon_stat', { p_dungeon_id: dungeonId, p_stat: stat });
  if (error) console.warn(`[persistence] No se pudo registrar ${stat}: ${error.message}`);
}
