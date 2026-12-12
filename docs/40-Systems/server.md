---
tags: [system, server]
code: packages/server/src/
---

# Server

Node 24 with `ws`, with no framework. See [[0003-authoritative-ws-server]].

## Files

| File | Contents |
|---|---|
| `index.ts` | HTTP server with `/health`, the WebSocket server, the per-connection limits, the heartbeat and a clean shutdown on SIGINT and SIGTERM |
| `Room.ts` | A room: one `DungeonSimulation` and its connected clients |
| `env.ts` | Configuration. Loads the repo root `.env` if present (`process.loadEnvFile`) |
| `persistence.ts` | Optional Supabase client (service role): loads `map_data` and records stats |

## Room

- There is **a single room**, `main`, with a maximum of 4 players.
- When the first player joins an empty room, a **new simulation** is created (enemies and mechanisms reset) and the 20 Hz timer starts. When the last one leaves, the timer stops.
- `handle()` applies each command and calls `flush()` straight away, without waiting for the tick.
- `flush()` sends `STATE` if the simulation is dirty, then `EVENTS` if there are any. If the room has a `dungeonId`, it records `clear` and `death` stats through the `increment_dungeon_stat` RPC.

## Configuration

| Variable | Default | Use |
|---|---|---|
| `PORT` | 2567 | HTTP and WebSocket port |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | empty | Enable persistence. Without them it runs in memory |
| `DUNGEON_ID` | empty | Loads that `map_data` instead of the test map |

**The service role key is never exposed to the client and never committed.** `.env` is in `.gitignore`. In production none of these variables are set (see [[0007-persistence-on-vm-core]]).

## `/health`

Returns `{ ok, players, tickRate, persistence }`. The Docker healthcheck and the deployment checks use it.

## Docker image

`packages/server/Dockerfile` is multi-stage on `node:24-alpine`. The build context is the repo root. It only installs and builds `shared` and `server`, runs as the `node` user, and has a `HEALTHCHECK` with `wget` against `/health`. `.dockerignore` leaves out `art`, `supabase`, `tools`, `.env*` and other files. See [[deployment]].
