---
tags: [system, data]
code: packages/server/src/db/
---

# Database

PostgreSQL, as decided in [[0007-persistence-on-vm-core]]. In production it is the shared Postgres container on vm-core, reached with `DATABASE_URL`, which is **not deployed yet**. In development and tests it is **PGlite** in `.data/pglite` or in memory. Only the game server talks to the database. The client goes through the HTTP API (see [[server]]).

## Tables

Defined in `db/migrations.ts`: migration 1 `initial_schema`, and migration 2 `dungeon_moderation` (2026-12-15), which adds `moderated_at` and `moderation_reason` to `dungeons`:

| Table | Contents | In use |
|---|---|---|
| `accounts` | `username` (3–20 characters, unique ignoring case), `password_hash` (`scrypt$N$r$p$salt$hash`) | Yes |
| `sessions` | `token_hash` (SHA-256 of the token), `account_id`, `expires_at` | Yes |
| `dungeons` | `owner_id`, `title`, `map_data` (JSONB, see [[map-format]]), `revision`, `is_validated`, `clear_count`, `death_count`, `recommended_level`, `min_players`, `tile_x`/`tile_y` (nullable), `expires_at`, `moderated_at`/`moderation_reason` (null unless unpublished by an admin). `tile_x`/`tile_y` is the plot, unique | Yes |
| `characters` | `account_id`, `name`, `class`, `level`, `xp`, `stats`/`inventory` (JSONB), world position | No (phase 5) |
| `world_tiles` | PK `(x, y)`, `biome`, `tile_type`. GiST index on `point(x, y)`. Seeded once at startup from `generateWorld` (see [[world-map]]) | Yes |
| `schema_migrations` | Applied migrations | Yes |

## Invariants kept by the database

- **Anti-troll:** the trigger `dungeons_invalidate_on_edit` increments `revision` and sets `is_validated = false` whenever `map_data` changes. Saving an identical map changes nothing.
- **Published** means `is_validated and moderated_at is null` (and not expired). Moderation does not touch `is_validated`, so restoring a dungeon publishes it again unless it was edited meanwhile.
- **Validation tied to a revision:** `markValidated(id, revision)` only publishes the dungeon if `revision` still matches, so an edit made during a validation run voids that run.
- `updated_at` is maintained by a trigger on the tables that have it.
- Deleting an account deletes its sessions, characters and dungeons (`on delete cascade`).
- **One dungeon per plot** (`unique (tile_x, tile_y)`), and a plot must exist in `world_tiles` (foreign key). The API only places published dungeons, and only on `PLAYER_PLOT` tiles.
- **The world is seeded once:** `Repository.seedWorld` fills `world_tiles` when it is empty and gives the dungeons already published the free plots nearest the centre. It never regenerates a seeded world (see [[0018-world-map-and-plots]]).

There is no RLS: the database never sees a client. Authorization lives in `api.ts` and `RoomManager.ts`.

## Working with it

- **Reset the local database:** stop the server and delete `.data/pglite`.
- **Schema change:** append a new entry to `MIGRATIONS` with the next `id`. **Never edit a published migration.** Add a server test when the change carries a rule.
- **Inspect the local database:** PGlite has no network port. Either write a quick script with `connectPglite('.data/pglite')`, or point the server at a real Postgres with `DATABASE_URL`.
- **History:** the original Supabase schema (RLS, `auth.users`, a 32×32 world seed, replaced by the generated 128×128 world) was deleted on 2026-12-12 and is in git history, in commits before `3ee966f`.
