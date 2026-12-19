// Numbered SQL migrations. Applied at startup, in order, exactly once
// (schema_migrations table). Never edit one already published: add another.
import type { Db } from './db.js';

export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'initial_schema',
    sql: /* sql */ `
create type character_class as enum ('WARRIOR', 'MAGE', 'RANGER', 'CLERIC');
create type biome as enum ('MOUNTAIN', 'FOREST', 'SNOW', 'VOLCANIC', 'COAST');
create type world_tile_type as enum ('EMPTY', 'OFFICIAL_DUNGEON', 'PLAYER_PLOT');

create function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Own accounts (ADR-0007): username + scrypt-hashed password.
create table accounts (
  id            uuid primary key default gen_random_uuid(),
  username      text not null check (char_length(username) between 3 and 20 and username ~ '^[A-Za-z0-9_-]+$'),
  password_hash text not null,
  created_at    timestamptz not null default now()
);
create unique index accounts_username_lower_idx on accounts (lower(username));

-- Sessions: only the SHA-256 hash of the token is stored.
create table sessions (
  token_hash text primary key,
  account_id uuid not null references accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_account_idx on sessions (account_id);

-- Persistent characters (phase 5; not used yet).
create table characters (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  name       text not null check (char_length(name) between 2 and 24),
  class      character_class not null,
  level      integer not null default 1 check (level between 1 and 100),
  xp         bigint not null default 0 check (xp >= 0),
  stats      jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  inventory  jsonb not null default '[]'::jsonb check (jsonb_typeof(inventory) = 'array'),
  world_x    integer not null default 0,
  world_y    integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, name)
);
create trigger characters_set_updated_at before update on characters
  for each row execute function set_updated_at();

-- World map (phase 4; not used yet).
create table world_tiles (
  x          integer not null,
  y          integer not null,
  biome      biome not null,
  tile_type  world_tile_type not null default 'EMPTY',
  updated_at timestamptz not null default now(),
  primary key (x, y)
);
create index world_tiles_point_gist_idx on world_tiles using gist (point(x, y));
create trigger world_tiles_set_updated_at before update on world_tiles
  for each row execute function set_updated_at();

-- Dungeons created in the editor. Only published once validated
-- (its author clears it online). The world plot arrives in phase 4.
create table dungeons (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid references accounts (id) on delete cascade, -- null = official
  title             text not null check (char_length(title) between 3 and 48),
  map_data          jsonb not null check (jsonb_typeof(map_data) = 'object'),
  revision          integer not null default 1,
  is_validated      boolean not null default false,
  recommended_level integer not null default 1 check (recommended_level between 1 and 100),
  min_players       integer not null default 1 check (min_players between 1 and 4),
  tile_x            integer,
  tile_y            integer,
  expires_at        timestamptz,
  clear_count       integer not null default 0 check (clear_count >= 0),
  death_count       integer not null default 0 check (death_count >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (tile_x, tile_y) references world_tiles (x, y) on delete set null,
  unique (tile_x, tile_y)
);
create index dungeons_owner_idx on dungeons (owner_id);
create index dungeons_published_idx on dungeons (is_validated, updated_at desc);
create trigger dungeons_set_updated_at before update on dungeons
  for each row execute function set_updated_at();

-- Anti-troll: any map change bumps the revision and unpublishes.
create function dungeons_invalidate_on_edit() returns trigger language plpgsql as $$
begin
  if new.map_data is distinct from old.map_data then
    new.revision := old.revision + 1;
    new.is_validated := false;
  end if;
  return new;
end;
$$;
create trigger dungeons_invalidate_on_edit before update on dungeons
  for each row execute function dungeons_invalidate_on_edit();
`,
  },
  {
    id: 2,
    name: 'dungeon_moderation',
    sql: /* sql */ `
-- Moderation: a removed dungeon is neither listed nor playable, even if still
-- validated. Only an admin removes or restores it.
alter table dungeons
  add column moderated_at      timestamptz,
  add column moderation_reason text check (moderation_reason is null or char_length(moderation_reason) <= 200);
`,
  },
];

export async function migrate(db: Db): Promise<number[]> {
  await db.exec(`create table if not exists schema_migrations (
    id integer primary key, name text not null, applied_at timestamptz not null default now())`);
  const done = new Set((await db.query<{ id: number }>('select id from schema_migrations')).map((r) => r.id));
  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    // One transaction per migration (the simple protocol runs everything on one connection).
    await db.exec(`begin;\n${m.sql}\ninsert into schema_migrations (id, name) values (${m.id}, '${m.name}');\ncommit;`);
    applied.push(m.id);
  }
  return applied;
}
