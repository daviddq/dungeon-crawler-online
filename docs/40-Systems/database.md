---
tags: [system, data]
code: supabase/schema.sql, supabase/migrations/, supabase/seed.sql
status: designed, unused
---

# Database

> [!warning] Not in use
> The schema is written for Supabase, and **production does not use it**: the server runs in memory. [[0007-persistence-on-vm-core]] settles where persistence goes: **PostgreSQL in the shared container on vm-core**, with our own accounts and all access through the game server. The **data model** below carries over. These pieces go away: `auth.users` (replaced by an `accounts` table), RLS and grants for anonymous clients, and the `supabase/` folder itself, once the new migrations exist.

## Tables

| Table | Contents |
|---|---|
| `profiles` | One-to-one with `auth.users`: `username`, `avatar_url`. Created by a trigger (`handle_new_user`) on sign-up |
| `characters` | `user_id`, `name`, `class` (`WARRIOR`, `MAGE`, `RANGER`, `CLERIC`), `level`, `xp`, `stats` and `inventory` (JSONB), `world_x`/`world_y` |
| `world_tiles` | World map: PK `(x, y)`, `biome` (`MOUNTAIN`, `FOREST`, `SNOW`, `VOLCANIC`, `COAST`), `tile_type` (`EMPTY`, `OFFICIAL_DUNGEON`, `PLAYER_PLOT`). GiST index on `point(x, y)` for window queries |
| `dungeons` | `owner_id` (null for official dungeons), `tile_x`/`tile_y` (unique, FK to `world_tiles`), `title`, `recommended_level`, `min_players`, `map_data` (JSONB, see [[map-format]]), `is_validated`, `expires_at`, `clear_count`, `death_count` |

## Security

- **RLS on every table.** Clients read public data and create or edit only their own.
- **Column-level grants:** progress (XP, level, inventory, counters, validation) is written only by the server with the service role.
- **Anti-troll:** a dungeon is inserted with `is_validated = false`, and a trigger resets it to `false` whenever `map_data` changes. Only the server validates it, once its creator has beaten it.
- **Plot rotation:** `expires_at` plus `release_expired_plots()`, meant to be scheduled with `pg_cron`.
- **Stats RPC:** `increment_dungeon_stat(id, 'clear' | 'death')`, service role only.

## Files

- `supabase/schema.sql` and `supabase/migrations/20261211000000_initial_schema.sql`: identical. **Keep them in sync** while both exist.
- `supabase/seed.sql`: a 32×32 world by biome.
- `supabase/config.toml`: written by hand, because the Supabase CLI was not installed.

## Using it locally (if Supabase is kept)

1. Install the Supabase CLI (requires Docker).
2. Run `supabase start`.
3. Copy the URL and keys from `supabase status` into `.env`.

Alternatively, paste `schema.sql` into the SQL editor of a cloud project. With credentials in `.env`, the server enables persistence and reports it in `/health`.
