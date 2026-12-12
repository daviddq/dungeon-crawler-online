---
tags: [history, session]
date: 2026-12-12
commits: c6d17fe, 339f56d, cbeb01c, fefe576, 3ee966f
---

# 2026-12-12 · Phase 3: accounts, persistence and the dungeon editor

## Request

"Adelante con la fase 3" (go ahead with phase 3), right after ADR-0007 was accepted.

## What was done

- **Development approach:** build and test everything locally first, and deploy Postgres and production at the end, with the user's approval. Docker Desktop was not running, so **PGlite** (Postgres in WebAssembly) was adopted for development and tests. Production keeps `pg`.
- **Shared** (`c6d17fe`):
  - `lintDungeon` (ids, placement, links, exit reachability);
  - `normalizeDungeonData`;
  - a stricter `validateDungeonData`;
  - protocol v2, where `JOIN` carries a token and dungeon and `WELCOME` carries `RoomInfo`.
- **Server** (`339f56d`, `cbeb01c`):
  - SQL migrations ported from the Supabase schema, with `accounts`, `sessions` and a `revision` column;
  - the repository;
  - scrypt accounts with hashed session tokens;
  - the HTTP API with CORS and rate limits;
  - a `RoomManager` with published rooms and private validation rooms;
  - publishing tied to the revision that was played;
  - the Supabase client removed;
  - 4 server tests on PGlite.
- **Client** (`fefe576`):
  - account widget and dungeon picker in the online menu;
  - the editor page;
  - offline test runs through `?testmap`;
  - victory text that depends on the room;
  - a mechanisms panel that summarizes large maps.
- **Clean-up** (`3ee966f`): `supabase/` deleted as ADR-0007 decided, and the README updated.
- **Tested end to end in the browser** against the local server:
  - create an account, build a map with the editor's real mouse and keyboard events;
  - live lint and undo, then save as a draft;
  - validation run: lever → linked door → skeleton fight → exit. The dungeon got published;
  - after logging out, a guest sees it in the menu and plays it;
  - an offline test run of the editor's map;
  - no console errors.

## Decisions

- [[0007-persistence-on-vm-core]], implementation section: PGlite in development and tests, migrations embedded in code, nullable plots, `revision`.
- Validation rooms hold one player: the author alone has to clear the dungeon.
- Guests can play published dungeons. Creating dungeons needs an account.

## Deployment (same day)

With the user's approval, in the `azure` repo (`5f06503`, `6dd1893`):
- shared `postgres` container (17.12, data checksums);
- `add-database.sh` created the `dungeon` role and database and wrote `DATABASE_URL` into the VM's `.env`;
- `postgres-backup.timer` runs daily local dumps; restore tested into a scratch database.

Then the server (migration 1 applied, `/health` reports `postgres`) and the client went out back to back. A production smoke test passed and its account was deleted afterwards:
- pages and CORS (only the game's origin is allowed);
- sign up, `/me`, draft creation, draft hidden from guests, 422 on a bad map, logout;
- WebSocket `JOIN` with protocol v2.

Pitfall found: `git archive` on Windows writes CRLF (see [[known-issues]]).

## Left pending

- Off-VM backups (NAS and Blob) in the `azure` repo.
- Account management and moderation (see [[roadmap]]).
