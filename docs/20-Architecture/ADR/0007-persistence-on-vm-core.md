---
tags: [adr, data, infrastructure]
status: accepted
date: 2026-12-12
---

# ADR-0007: PostgreSQL on vm-core, own accounts, all access through the game server

## Context

The initial brief planned for **Supabase**: PostgreSQL with RLS, `auth.users` for accounts, and `supabase-js` on the server. The schema is written (see [[database]]) but nothing uses it. The server runs in memory.

While deploying to Azure ([[0006-personal-azure-hosting]]), the user decided persistence would also live on vm-core. Phase 3, the dungeon editor, needs accounts and stored dungeons, so this had to be settled first (see [[roadmap]]).

**ADR-0006 of the `azure` repo** says SQLite is the default there. Postgres is only for services that need it, as **one shared Postgres container** with one database and one role per service.

The user weighed the two options on 2026-12-12 and chose PostgreSQL:

| | SQLite | PostgreSQL |
|---|---|---|
| RAM | 0 MB extra (in-process) | ~200 MB on a 4 GB VM |
| Operations | One file on the container volume | A new shared service: patches, roles, `pg_dump`, monthly restore tests |
| Current schema | Rewrite it (JSON as text, no GiST, no `pg_cron`) | Mostly reusable |
| Several processes writing | Weak | Fine (`RoomManager` across processes, separate services later) |
| Tests | In-memory DB | Need Postgres in Docker |

## Decision

1. **Engine: PostgreSQL** in the **shared Postgres container on vm-core** (`services/postgres` in the `azure` repo, prepared but not deployed yet). The game gets its own database (`dungeon`) and its own least-privilege role. Do not use Azure Database for PostgreSQL or Supabase cloud.
2. **Accounts: our own, with username and password.**
   - Passwords are hashed with **scrypt** (`node:crypto`), with no external dependency.
   - Logging in returns a random **session token**. The database stores only its hash, plus an expiry date.
   - There is no email, so a forgotten password has to be reset by hand.
3. **Access: everything goes through the game server.**
   - The same Node process serves a small **HTTP API**: sign up, log in, dungeon CRUD for the editor, and later the world map. It runs next to the existing WebSocket.
   - **The client never talks to the database.** Authorization lives in server code, so RLS is not needed.
   - `JOIN` carries the session token, which means a `PROTOCOL_VERSION` bump (see [[network-protocol]]).
4. **`supabase/` and `packages/server/src/persistence.ts` are deleted when the new persistence lands.**
   - The **data model** is kept: profiles, characters, `world_tiles`, and `dungeons` with anti-troll validation, expiry and stats. It is rewritten as plain PostgreSQL migrations owned by the server.
   - An `accounts` table replaces `auth.users`.
   - RLS policies and grants for anonymous clients are dropped. Triggers that protect invariants stay, such as resetting `is_validated` when `map_data` changes.
   - Git history keeps the Supabase version.

## Implementation notes

These are suggestions, to confirm when building:

- **Driver:** `pg` (node-postgres) with a small pool.
- **Migrations:** numbered SQL files in `packages/server`, applied at startup and tracked in a `schema_migrations` table.
- **A repository interface** between the server and the database. Server tests use an in-memory fake, so they do not need Docker. The simulation stays pure (see [[0002-shared-simulation]]).
- **Secrets:** the database password goes in `services/dungeon/.env` on the VM, which is not committed, following the `azure` repo's `.env.example` convention. Never in this repo.
- **Rate-limit** sign-up and login attempts.

## Consequences

- **The `azure` repo has to deploy `services/postgres` first.** This service is the first one that needs it. Daily encrypted `pg_dump` to Blob and monthly restore tests become the user's responsibility (see the `azure` runbooks).
- It costs about 200 MB of RAM on vm-core. Watch the budget there.
- Persistence tests need a real Postgres, in Docker, for anything below the repository interface.
- Client and server must be deployed together when `JOIN` changes.
- The anti-troll rule, plot expiry and stats work as designed. The server validates dungeons, and expiry runs as a timer in Node, or with `pg_cron` if the shared container has it.
