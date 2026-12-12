---
tags: [roadmap]
updated: 2026-12-12
---

# Roadmap

Phases 1 and 2 are done (see [[current-state]]). This is the planned order. Every phase must leave the game deployable.

## Phase 3: 2D dungeon editor

- Canvas editor on top of the [[map-format]] (`DungeonMapData`). It paints walls, floor and pits, places torches, levers, plates, doors, traps, enemies and the exit, and links triggers to doors (`lockedBy`).
- Live validation with `validateDungeonData`, plus a BFS check that the exit is reachable. Today `validateDungeonData` only checks the shape and bounds of the map: it does not check that linked ids exist or that the exit can be reached.
- A "try it" mode using the offline simulation, which already exists (see [[0002-shared-simulation]]).
- Anti-troll publishing: the server marks a dungeon as validated when its creator beats it (the `CLEARED` event).
- Needs **accounts and persistence**, as decided in [[0007-persistence-on-vm-core]]. In order:
  1. Deploy the shared `services/postgres` container on vm-core (`azure` repo), with backups.
  2. Add a persistence layer to the server: `pg`, migrations ported from the Supabase schema, a repository interface. Then delete `supabase/` and `persistence.ts`.
  3. Accounts: sign up and log in over HTTP (scrypt, session tokens), and send the token in `JOIN` (a protocol bump).
  4. The editor itself.

## Phase 4: World map and camps

- 2D world map by biome on top of `world_tiles`, with window queries (see [[database]]).
- Plot rent and upkeep (`expires_at`, `release_expired_plots`).
- Camp or pre-dungeon hub: recruiting lobby and `min_players` before the instance is created.
- `RoomManager`: one instance per party and dungeon, replacing the single `main` room of the [[server]]. The WebSocket is authenticated.

## Phase 5: Progression and content

- XP, levels and inventory, persisted by the server.
- More classes, skills and enemies: ranged, casters, bosses. Every new enemy needs its sprite sheet (see [[generating-sprites]]).
- Client-side movement prediction with reconciliation.
- Positional audio.
- More mechanisms: darts, pits you can fall into, teleporters, keys.

## Loose ends

Small tasks found along the way that belong to no phase:

- [x] Merge the `feat/dungeon-crawler` branch of the `azure` repo (2026-12-12).
- [x] Add `vm-core` to `~/.ssh/config` (2026-12-12).
- [x] `.claude/launch.json` goes into `.gitignore` (2026-12-12).
- [x] Decide what happens to `supabase/`: delete it when the new persistence lands ([[0007-persistence-on-vm-core]]).
- [x] Reconnect automatically when the WebSocket drops (2026-12-12).
- [ ] Reconnection without losing your place: needs sessions on the server, which come with accounts.
- [ ] Add tests: rendering and the server have none.
