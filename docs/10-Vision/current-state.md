---
tags: [status]
updated: 2026-12-12
---

# Current state

**Phases 1 and 2 are done.** The playable dungeon prototype is live at https://dungeons.daviddiaz.es. Last reviewed commit: `5f8e9f1` (2026-12-12).

## What works

| Area | What exists | Note |
|---|---|---|
| Rules | Grid movement, collision, combat with GCD and cooldowns, AI with telegraphed attacks, levers, plates, doors, spike trap, exit | [[simulation]] |
| Modes | Offline (simulation in the browser) and online (authoritative server, up to 4 players) | [[0002-shared-simulation]] |
| Map | "Cripta de Pruebas", 12×12 | [[test-crypt]] |
| Scene | Procedural stone with real displacement, 7 shadow-casting torches, high or low quality | [[scene-rendering]] |
| Characters | Painted sprite sheets for the skeleton and all 4 classes | [[sprites]] |
| HUD | Minimap with fog, party panel, d-pad with key labels, 4 skills with cooldowns, log and chat, mechanisms panel | [[controls-and-hud]] |
| Controls | Configurable scheme: "A/D turn" (default) or "Q/E turn" | [[controls-and-hud]] |
| Production | Server container on vm-core, client on Static Web Apps | [[deployment]] |
| Tests | 8 simulation tests (`node:test`) | [[local-development]] |

## Not built yet

- **Persistence:** the server runs in memory. It will use PostgreSQL on vm-core with its own accounts (see [[0007-persistence-on-vm-core]]). The old Supabase schema is still in the repo, unused, until that lands.
- **Accounts:** there is no login. The name is typed in the menu and the server does not authenticate anyone.
- **More than one room:** there is a single `main` room for 4 players. When it empties, the dungeon resets.
- **Dungeon editor, world map, camps and progression:** these are phases 3, 4 and 5 of the [[roadmap]].
- **Client-side prediction:** the 150 ms interpolation hides latency on a LAN, but high latency will be noticeable.
- **Audio:** there is none.

## Known limitations

See [[known-issues]]. The ones that matter most for further development:

- In online mode the party panel shows the real teammates. In offline mode it shows 3 simulated allies (`MockParty`) that do not exist in the simulation.
- The server only loads a map from the database when `DUNGEON_ID` and credentials are set, and only then records stats.
- **Reconnecting gives the player a fresh start.** The client reconnects on its own after a drop, but the server keeps no sessions: the player comes back as a new player, and the dungeon starts over if the room was empty (see [[client]]).
