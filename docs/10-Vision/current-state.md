---
tags: [status]
updated: 2026-12-12
---

# Current state

**Phase 3, the dungeon editor, is built and tested locally, but not deployed.** Production at https://dungeons.daviddiaz.es still runs phase 2. Phase 3 needs PostgreSQL on vm-core first (see [[deployment]]).

Last reviewed commit: `3ee966f` (2026-12-12).

## What works

| Area | What exists | Note |
|---|---|---|
| Rules | Grid movement, collision, combat with GCD and cooldowns, AI with telegraphed attacks, levers, plates, doors, spike trap, exit | [[simulation]] |
| Modes | Offline (simulation in the browser) and online (authoritative server, up to 4 players per room) | [[0002-shared-simulation]] |
| Maps | The "Cripta de Pruebas" test map (12×12), plus any published community dungeon | [[test-crypt]] |
| Accounts | Username and password, session tokens. Optional for playing, required for creating dungeons | [[server]] |
| Dungeon editor | Paint tiles, place objects, link triggers, live lint, test offline, save drafts, publish by clearing the dungeon online | [[dungeon-editor]] |
| Rooms | The test crypt, one room per published dungeon, and a private validation room per draft | [[server]] |
| Persistence | PostgreSQL: `pg` in production, PGlite in development and tests | [[database]] |
| Scene | Procedural stone with real displacement, shadow-casting torches, high or low quality | [[scene-rendering]] |
| Characters | Painted sprite sheets for the skeleton and all 4 classes | [[sprites]] |
| HUD | Minimap with fog, party panel, d-pad with key labels, 4 skills with cooldowns, log and chat, mechanisms panel | [[controls-and-hud]] |
| Network | Protocol v2, automatic reconnection | [[network-protocol]], [[client]] |
| Production | Server container on vm-core and client on Static Web Apps, both still on phase 2 | [[deployment]] |
| Tests | 9 shared tests (simulation and lint) and 4 server tests (API, permissions, validation, rooms) | [[local-development]] |

## Not built yet

- **World map, plots and camps:** phase 4. The `world_tiles` table exists but nothing uses it.
- **Progression:** phase 5. The `characters` table exists but nothing uses it.
- **Sessions in rooms:** after a reconnection the server treats the player as a new one.
- **Account management:** there is no password change, password reset or account deletion. A forgotten password has to be reset by hand in the database.
- **Client-side prediction and audio.**

## Known limitations

See [[known-issues]]. The ones that matter most for further development:

- **Production cannot be updated piecemeal.** The new server requires `DATABASE_URL`, and the new client speaks protocol v2. Deploy Postgres, then the server and the client together (see [[deployment]]).
- In offline mode the party panel shows 3 simulated allies (`MockParty`) that do not exist in the simulation.
- The editor is limited to 40×40 maps, and only skeletons as enemies.
