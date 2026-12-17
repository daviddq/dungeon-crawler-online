---
tags: [vision]
status: current
date: 2026-12-11
---

# Game vision

**Dungeon Crawler Online** is a multiplayer 3D dungeon crawler that runs in the browser. It is played in first person on a grid, in the tradition of the classic grid-based crawlers, with a dark look and torch lighting. It is a **personal project** and uses no company resources (see [[0006-personal-azure-hosting]]).

The vision comes from the initial brief of 2026-12-11 (see [[2026-12-11-scaffold-and-prototype]]).

## Design rules

These rules define the game. Changing one is a design decision and deserves an ADR.

1. **Perspective and movement.** First-person 3D, dark and atmospheric, lit by dynamic torches. Movement is discrete: step forward, back or sideways by one tile, or turn 90°. On screen each step is interpolated over 150 ms so it feels smooth. See [[movement]].
2. **One entity per tile.** Each player has their own tile `(x, y)` and facing (`N`, `E`, `S`, `W`). Two entities, players or monsters, never share a tile, which makes collisions in narrow corridors tactical.
3. **Real-time combat** with a global cooldown (GCD) and per-skill cooldowns. Enemies **telegraph** their attacks: they visibly wind up before striking the tile in front of them, so players can dodge or answer with their class skill. Block is meant to be passive, from the shield and the character ([[0023-progression-levels-and-rewards]]); until that is built it is still an active skill. See [[combat]] and [[enemies-and-ai]].
4. **Fixed difficulty.** It does not scale with party size or level. Each dungeon has a level chosen by its author, which sets the strength of its enemies, and epic dungeons are made for 4 players ([[0023-progression-levels-and-rewards]], not built yet).
5. **Persistent world with user-generated content (UGC):**
   - A **world map** divided into biomes (mountains and dwarven mines, forest, snow, volcano, coast) with a limited number of plots.
   - **Territory rotation:** player dungeons have a temporary rent or upkeep, so the map does not fill up with abandoned content.
   - **Anti-troll rule:** to publish a dungeon, its creator has to beat it first.
6. **Three-level flow:** 2D world map → dungeon camp or hub (a recruiting lobby) → 3D dungeon instance.

## Technical pillars

- **Authoritative server:** the client only sends intents. See [[0003-authoritative-ws-server]].
- **The rules live in one place:** `packages/shared`, free of DOM and Node, and the same simulation runs online and offline. See [[0002-shared-simulation]].
- **Browser, nothing to install,** with adjustable graphics quality. See [[scene-rendering]].

## What is done

Phases 1 and 2, the playable dungeon prototype, are finished and in production. UGC, the world map and the camps exist only as design: there is an SQL schema but no code uses it. See [[current-state]] and [[roadmap]].
