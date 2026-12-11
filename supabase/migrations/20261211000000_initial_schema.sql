-- =============================================================================
-- Dungeon Crawler Online — esquema inicial (Supabase / PostgreSQL 15+)
-- -----------------------------------------------------------------------------
-- Este archivo es la referencia completa del esquema. Es idéntico a
-- supabase/migrations/20261211000000_initial_schema.sql (lo que aplica la CLI).
-- Puedes pegarlo tal cual en el SQL Editor de un proyecto Supabase vacío.
--
-- Principios:
--  * El servidor de juego usa la SERVICE ROLE KEY (salta RLS) para escribir
--    progreso (xp, nivel, estadísticas de mazmorras, validación).
--  * Los clientes (anon / authenticated) solo pueden leer lo público y
--    modificar lo suyo en columnas "seguras" (anti-trampas).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tipos enumerados
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.character_class as enum ('WARRIOR', 'MAGE', 'RANGER', 'CLERIC');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.biome as enum ('MOUNTAIN', 'FOREST', 'SNOW', 'VOLCANIC', 'COAST');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.world_tile_type as enum ('EMPTY', 'OFFICIAL_DUNGEON', 'PLAYER_PLOT');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Utilidad: updated_at automático
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (1:1 con auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique
              check (char_length(username) between 3 and 24 and username ~ '^[A-Za-z0-9_\-]+$'),
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Crea el perfil automáticamente al registrarse un usuario.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_name text;
begin
  base_name := coalesce(
    nullif(regexp_replace(new.raw_user_meta_data ->> 'username', '[^A-Za-z0-9_\-]', '', 'g'), ''),
    'adventurer'
  );
  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    left(base_name, 15) || '_' || substr(replace(new.id::text, '-', ''), 1, 8),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- characters
-- ---------------------------------------------------------------------------
create table if not exists public.characters (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 24),
  class       public.character_class not null,
  level       integer not null default 1 check (level between 1 and 100),
  xp          bigint  not null default 0 check (xp >= 0),
  stats       jsonb   not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  inventory   jsonb   not null default '[]'::jsonb check (jsonb_typeof(inventory) = 'array'),
  world_x     integer not null default 0,
  world_y     integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, name)
);

create index if not exists characters_user_id_idx on public.characters (user_id);
-- Búsqueda de personajes cercanos en el mapamundi.
create index if not exists characters_world_pos_idx on public.characters (world_x, world_y);

drop trigger if exists characters_set_updated_at on public.characters;
create trigger characters_set_updated_at
  before update on public.characters
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- world_tiles (mapamundi por biomas)
-- ---------------------------------------------------------------------------
create table if not exists public.world_tiles (
  x          integer not null,
  y          integer not null,
  biome      public.biome not null,
  tile_type  public.world_tile_type not null default 'EMPTY',
  updated_at timestamptz not null default now(),
  primary key (x, y)
);

-- Consultas por ventana/rectángulo del mapa: point(x,y) <@ box(...)
create index if not exists world_tiles_point_gist_idx
  on public.world_tiles using gist (point(x, y));
create index if not exists world_tiles_biome_type_idx
  on public.world_tiles (biome, tile_type);

drop trigger if exists world_tiles_set_updated_at on public.world_tiles;
create trigger world_tiles_set_updated_at
  before update on public.world_tiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- dungeons (oficiales y UGC)
-- ---------------------------------------------------------------------------
create table if not exists public.dungeons (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid references public.profiles (id) on delete set null, -- null = oficial
  tile_x             integer not null,
  tile_y             integer not null,
  title              text not null check (char_length(title) between 3 and 64),
  recommended_level  integer not null default 1 check (recommended_level between 1 and 100),
  min_players        integer not null default 1 check (min_players between 1 and 4),
  -- Matriz de casillas + puertas, palancas, placas, enemigos y eventos.
  -- Formato: ver packages/shared/src/types.ts (DungeonMapData).
  map_data           jsonb not null
                     check (jsonb_typeof(map_data) = 'object'
                            and map_data ? 'width' and map_data ? 'height' and map_data ? 'rows'),
  -- Anti-troll: solo se publica tras superarla su creador (lo marca el servidor).
  is_validated       boolean not null default false,
  -- Rotación de parcelas: alquiler / mantenimiento. null = sin caducidad (oficial).
  expires_at         timestamptz,
  clear_count        integer not null default 0 check (clear_count >= 0),
  death_count        integer not null default 0 check (death_count >= 0),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (tile_x, tile_y) references public.world_tiles (x, y) on delete cascade,
  -- Una mazmorra activa por parcela.
  unique (tile_x, tile_y)
);

create index if not exists dungeons_owner_idx on public.dungeons (owner_id);
create index if not exists dungeons_expires_idx on public.dungeons (expires_at) where expires_at is not null;
create index if not exists dungeons_validated_idx on public.dungeons (is_validated, recommended_level);

drop trigger if exists dungeons_set_updated_at on public.dungeons;
create trigger dungeons_set_updated_at
  before update on public.dungeons
  for each row execute function public.set_updated_at();

-- Si cambia el mapa, la mazmorra debe re-validarse (anti-troll).
create or replace function public.dungeons_invalidate_on_edit()
returns trigger
language plpgsql
as $$
begin
  if new.map_data is distinct from old.map_data then
    new.is_validated := false;
  end if;
  return new;
end;
$$;

drop trigger if exists dungeons_invalidate_on_edit on public.dungeons;
create trigger dungeons_invalidate_on_edit
  before update on public.dungeons
  for each row execute function public.dungeons_invalidate_on_edit();

-- ---------------------------------------------------------------------------
-- RPCs del servidor (solo service_role)
-- ---------------------------------------------------------------------------
create or replace function public.increment_dungeon_stat(p_dungeon_id uuid, p_stat text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_stat = 'clear' then
    update public.dungeons set clear_count = clear_count + 1 where id = p_dungeon_id;
  elsif p_stat = 'death' then
    update public.dungeons set death_count = death_count + 1 where id = p_dungeon_id;
  else
    raise exception 'Unknown stat %', p_stat;
  end if;
end;
$$;

-- Libera parcelas caducadas (programable con pg_cron, p.ej. cada hora).
create or replace function public.release_expired_plots()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  released integer;
begin
  with expired as (
    delete from public.dungeons
    where expires_at is not null and expires_at < now()
    returning tile_x, tile_y
  )
  select count(*) into released from expired;
  return released;
end;
$$;

revoke all on function public.increment_dungeon_stat(uuid, text) from public, anon, authenticated;
revoke all on function public.release_expired_plots() from public, anon, authenticated;
grant execute on function public.increment_dungeon_stat(uuid, text) to service_role;
grant execute on function public.release_expired_plots() to service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles    enable row level security;
alter table public.characters  enable row level security;
alter table public.world_tiles enable row level security;
alter table public.dungeons    enable row level security;

-- profiles: lectura pública (nombres), escritura solo del propio usuario.
drop policy if exists "profiles_select_all" on public.profiles;
create policy "profiles_select_all" on public.profiles
  for select to anon, authenticated using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- characters: el jugador ve/crea/borra los suyos. Progreso (xp, nivel, stats,
-- inventario, posición) solo lo escribe el servidor con service_role.
drop policy if exists "characters_select_own" on public.characters;
create policy "characters_select_own" on public.characters
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "characters_insert_own" on public.characters;
create policy "characters_insert_own" on public.characters
  for insert to authenticated
  with check ((select auth.uid()) = user_id and level = 1 and xp = 0);

drop policy if exists "characters_delete_own" on public.characters;
create policy "characters_delete_own" on public.characters
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Solo permitimos renombrar desde el cliente.
revoke update on public.characters from anon, authenticated;
grant update (name) on public.characters to authenticated;
drop policy if exists "characters_update_own_name" on public.characters;
create policy "characters_update_own_name" on public.characters
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- world_tiles: lectura pública; escritura solo service_role.
drop policy if exists "world_tiles_select_all" on public.world_tiles;
create policy "world_tiles_select_all" on public.world_tiles
  for select to anon, authenticated using (true);

-- dungeons: públicas si están validadas y no caducadas; el dueño ve las suyas.
drop policy if exists "dungeons_select_public_or_own" on public.dungeons;
create policy "dungeons_select_public_or_own" on public.dungeons
  for select to anon, authenticated
  using (
    (is_validated and (expires_at is null or expires_at > now()))
    or owner_id = (select auth.uid())
  );

drop policy if exists "dungeons_insert_own_unvalidated" on public.dungeons;
create policy "dungeons_insert_own_unvalidated" on public.dungeons
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and is_validated = false
    and clear_count = 0
    and death_count = 0
    and exists (
      select 1 from public.world_tiles t
      where t.x = tile_x and t.y = tile_y and t.tile_type = 'PLAYER_PLOT'
    )
  );

-- El dueño solo puede editar contenido (no validación, contadores ni caducidad).
revoke update on public.dungeons from anon, authenticated;
grant update (title, recommended_level, min_players, map_data) on public.dungeons to authenticated;
drop policy if exists "dungeons_update_own" on public.dungeons;
create policy "dungeons_update_own" on public.dungeons
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "dungeons_delete_own" on public.dungeons;
create policy "dungeons_delete_own" on public.dungeons
  for delete to authenticated using (owner_id = (select auth.uid()));
