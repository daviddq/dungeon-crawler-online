---
tags: [system, server]
code: packages/server/src/
---

# Server

Node 24 with `ws`, with no framework. A single process serves the game's **WebSocket**, a small **HTTP API** and `/health`. See [[0003-authoritative-ws-server]] and [[0007-persistence-on-vm-core]].

## Files

| File | Contents |
|---|---|
| `index.ts` | HTTP server, WebSocket server, connection limits, async `JOIN`, heartbeat, session sweeper, clean shutdown |
| `RoomManager.ts` | Chooses or creates the room for a `JOIN`. Reports joins to public rooms and each room's presence |
| `Room.ts` | One `DungeonSimulation` and its clients. Hooks for joins, clears, deaths and empty rooms |
| `notify.ts` | Telegram notices when someone joins (see [[join-notifications]]) |
| `api.ts` | HTTP API: accounts and dungeons. CORS and rate limits |
| `auth.ts` | scrypt password hashes, session tokens, the token's SHA-256 |
| `db/db.ts` | `Db` interface over `pg` (production) or PGlite (development and tests) |
| `db/migrations.ts` | SQL migrations, applied at startup |
| `db/repository.ts` | All the SQL (see [[database]]) |
| `env.ts` | Configuration. Loads the repo root `.env` if present |

## Rooms

Each playable dungeon (the test crypt and every published dungeon) runs as **instances**, each with its own simulation. See [[0017-dungeon-instances-and-party-codes]].

| Room | Key | Who | Players |
|---|---|---|---|
| Public instance | `crypt#<n>` or `d:<id>#<n>` | Anyone who joins without a party, guests included | 4 |
| Private instance | same keys, with an invite code in `RoomInfo.party` | Whoever has the code | 4 |
| Validation run | `v:<id>:<account>` | Only the dungeon's author, signed in | 1 |

- **Public matchmaking:** a `JOIN` without `party` goes to the public instance of that dungeon that has room and the most players, so players still meet. When all are full, a new instance opens.
- **Private parties:** `party: "new"` opens a private instance with a 6-character invite code (alphabet without 0/O and 1/I, `PARTY_CODE_ALPHABET` in `shared`). `party: "<code>"` joins it. Errors: the code no longer exists, belongs to another dungeon, or the party is full. Drafts ignore `party`: validation runs are always alone.
- `RoomManager.instancesOf(dungeonId)` lists a dungeon's instances (tests and moderation).

- A room creates a **new simulation** when its first player joins, and stops its 20 Hz timer when the last one leaves. Every room is deleted when it empties, and a private one frees its code.
- There are at most 50 rooms (`MAX_ROOMS`), instances and validation runs together.
- **A dropped player is held** for `RECONNECT_GRACE_SECONDS` (60 by default) when the socket closes with any code other than 1000 or 1001. The entity stays in its tile and keeps its slot, marked `away`, and enemies ignore it. A `JOIN` with that player's `resume` token, and the same account, gets it back with `WELCOME.resumed = true`; if the old socket still looks open, it is closed with 4002. Players who do not come back in time leave the room. A clean close (1000 or 1001: leaving the page) frees the slot at once. See [[0015-resume-after-a-drop]].
- **Idle players are kicked** after `IDLE_TIMEOUT_MINUTES` without sending any command (15 by default, in every room). The player gets a log line and an `ERROR`, so the client stops reconnecting and asks to reload. The others see "X se ha desconectado por inactividad." The heartbeat cannot catch this case: a forgotten tab still answers pings, and after a server restart it reconnects on its own. See [[0014-idle-kick]].
- **Published rooms** record `clear` and `death` stats.
- **Moderation:** an admin (a username in `ADMIN_ACCOUNTS`) can unpublish a dungeon with a reason. `RoomManager.closeDungeon` sends everyone in its rooms an `ERROR` and closes them with 4003, and `open` refuses it for everyone, its owner included, until an admin restores it. See [[0016-dungeon-moderation]].
- **Validation rooms:** when the author reaches the exit, the server runs `markValidated(id, revision)` and announces the result in the log. It only succeeds if the map has not changed since the room was opened. Validation runs do not count stats.
- `JOIN` uses the name the player typed as the character name, with or without a session. A valid token only identifies the account: validation runs, `RoomInfo.account`, stats and the ignored accounts of [[join-notifications]] depend on it, never on the character name.
- Joining a **public** instance can send the owner a Telegram notice; private instances and validation runs never do (see [[join-notifications]]).

## HTTP API

All routes are under `/api/`. JSON in and out, with errors as `{ error, issues? }` and messages in Spanish. Authentication is `Authorization: Bearer <token>`.

| Method and path | Auth | What it does |
|---|---|---|
| `POST /api/auth/register` | — | `{username, password}` → `{token, account}`. Username 3–20 characters `[A-Za-z0-9_-]`, unique ignoring case. Password 8–128 characters |
| `POST /api/auth/login` | — | Same input → `{token, account}` |
| `POST /api/auth/logout` | token | Deletes the session |
| `GET /api/me` | token | `{account, isAdmin}` |
| `POST /api/auth/password` | token | `{currentPassword, newPassword}` → `{token, account}`. Wrong current password: 403. Closes **every** session of the account, then issues a new one for the caller |
| `GET /api/admin/dungeons` | admin | Dungeons unpublished by moderation, newest first |
| `POST /api/admin/dungeons/:id/unpublish` | admin | `{reason}` (1–200 characters) → unpublishes it, closes its rooms, returns `{dungeon}` |
| `POST /api/admin/dungeons/:id/restore` | admin | Lifts the moderation, returns `{dungeon}`. It is listed again if it was still validated |
| `DELETE /api/me` | token | `{password}` → deletes the account with its sessions, characters and dungeons (cascade). Wrong password: 403 |
| `GET /api/dungeons` | — | Published dungeons (summaries, up to 500). Summaries carry `tileX`/`tileY`, the plot or null |
| `GET /api/world` | — | `{world: {width, height, biomes, types}, taken: [{x, y}]}`: one character per tile, row by row (`encodeWorld`), and the plots held by any dungeon. 503 if the world is not seeded |
| `PUT /api/dungeons/:id/plot` | owner | `{x, y}` → places the published dungeon on that free plot, leaving its previous one. 409 if it is not published or the plot is taken, 400 if the tile is not a plot |
| `DELETE /api/dungeons/:id/plot` | owner | Takes the dungeon off its plot |
| `GET /api/dungeons/mine` | token | The caller's dungeons, drafts included |
| `GET /api/dungeons/:id` | — / owner | Full dungeon with `map`. Drafts and unpublished dungeons are visible only to their owner and to admins (404 for anyone else) |
| `POST /api/dungeons` | token | `{map}` → creates a draft. Maximum 20 per account |
| `PUT /api/dungeons/:id` | owner | `{map}` → updates it. A different map unpublishes it |
| `DELETE /api/dungeons/:id` | owner | Deletes it |

- **Maps** go through `validateDungeonData`, then `normalizeDungeonData` (unknown fields are dropped), then `lintDungeon`. Any lint error gives 422 with `issues` (see [[map-format]]).
- **Limits:**
  - body size: 256 KB;
  - 10 attempts per minute per IP (the last `X-Forwarded-For` entry, which Traefik sets) shared by sign-up, login, password change and account deletion. `ApiOptions.authAttemptsPerMinute` changes it; the tests raise it;
  - 60 writes per minute per account.
- **Sessions** last 30 days. Expired sessions are swept every hour.

## Configuration

| Variable | Default | Use |
|---|---|---|
| `PORT` | 2567 | HTTP and WebSocket port |
| `DATABASE_URL` | empty | PostgreSQL. **Required in production** |
| `PGLITE_DIR` | `<repo>/.data/pglite` | PGlite folder when there is no `DATABASE_URL`, or `memory` |
| `CORS_ORIGINS` | `*` | Origins allowed to call the API, separated by commas. In production: `https://dungeons.daviddiaz.es` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | empty | Join notifications, off without both. The token is secret |
| `ADMIN_ACCOUNTS` | empty | Usernames that may moderate dungeons, separated by commas, matched without case |
| `IDLE_TIMEOUT_MINUTES` | 15 | Minutes without commands before a player is kicked. `0` turns it off |
| `RECONNECT_GRACE_SECONDS` | 60 | Seconds a dropped player is held for a reconnection. `0` removes it at once |
| `NOTIFY_IGNORE_ACCOUNTS`, `CLIENT_URL`, `NOTIFY_BATCH_SECONDS`, `NOTIFY_COOLDOWN_MINUTES`, `TELEGRAM_API_URL` | see [[join-notifications]] | Tuning for join notifications |

The session tokens are bearer tokens and there are no cookies, so CORS only controls which origins may call the API.

## `/health`

Returns `{ ok, players, rooms, tickRate, database }`, where `database` is `postgres` or `pglite`. The Docker healthcheck and the deployment checks use it.

## Docker image

`packages/server/Dockerfile` is multi-stage on `node:24-alpine`. The build context is the repo root. It only installs and builds `shared` and `server`, runs as the `node` user, and has a `HEALTHCHECK` with `wget` against `/health`. The `node` user cannot write to `/app`, so **without `DATABASE_URL` the container fails at startup** because PGlite cannot create its folder. That is intended: production must use Postgres. See [[deployment]].

## Tests

`packages/server/test/notify.test.ts` covers join notifications (see [[join-notifications]]). `packages/server/test/rooms.test.ts` covers instances with a fake repository: public instances filling up to 4 before a new one opens, instances per dungeon, private parties (code, wrong dungeon, unknown code, full party, no notices), resuming inside a party, `closeDungeon` and `MAX_ROOMS`.

`packages/server/test/room.test.ts` covers the idle kick and holding and resuming dropped players (expiry, clean closes, account check, replacing a half-open socket), with an injected clock. The test script runs with `--test-force-exit`, so a failing room test cannot leave its 20 Hz timer hanging the run.

`packages/server/test/api.test.ts`, run with `npm test` against in-memory PGlite. It covers:

- migrations and their idempotence;
- scrypt;
- register, login, `/me` and logout;
- changing the password (current password required, other sessions closed) and deleting the account (password required, dungeons deleted, the name freed);
- dungeon CRUD and permissions;
- validation tied to the revision, and editing unpublishing a dungeon;
- room selection for drafts and published dungeons;
- moderation: only admins, a reason required, rooms closed, unpublished dungeons hidden from the list and refused by `RoomManager`, then restored.
