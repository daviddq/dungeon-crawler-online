---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0020: The exit is a portal back to the dungeon's plot

## Context

Since [[0018-world-map-and-plots]] every published dungeon can sit on a plot of the world map, and each plot has a biome. The exit was a blue rune: clearing showed "¡MAZMORRA SUPERADA!" and the player stayed in the dungeon until they reloaded. The user asked for dungeon exits to be portals to their biomes, and chose that crossing one takes the player **back to the dungeon's plot on the map**. The camp does not exist yet, so the map on the start screen is where the player goes.

## Decision

- **The room tells the client where the dungeon is.** `RoomInfo.plot` in `WELCOME` is `{ x, y, biome }` or `null`. `RoomManager.open` looks it up **on every join**, not when the instance opens, because the author can move the dungeon while an instance is still open. The crypt is at `OFFICIAL_CRYPT_TILE`. A dungeon without a plot (drafts, validation runs, dungeons not placed yet) gets `null`. A database error also gives `null`: it should not stop anyone from playing. The field is optional and was added without a version bump; an old client ignores it, and a new client treats it as missing on an old server.
- **The portal shows where it leads.** A spiral of magic floats over the exit tile and bobs slowly. Its centre is a window onto the destination for the plot's biome: a meadow (forest), a dwarven mine (mountain), a castle in the snow (snow), an erupting volcano (volcanic) and a beach with a palm tree (coast). The views are painted illustrations generated with Gemini, as WebP in `public/portals/` (about 45 KB each). A simpler version painted in canvas shows while the image loads, or if it fails. The spiral, the sparks it draws in, the floor ring and the light use the biome's colours (`PORTAL_PALETTES` in `render/portal.ts`). With `plot: null` the exit stays the blue rune with no portal. The user asked for the window on 2026-12-15, after a first version that was only a coloured swirl, and then for the views to come from Gemini.
- **Crossing is the clear itself.** On the first `CLEARED` of the local player, the victory panel names the biome and the plot. After 3.5 s the screen fades to the biome's colours, the client closes the connection (code 1000, so the server removes the player at once, with no reconnection grace) and loads the start screen with `?plot=x,y`. It keeps `mode`, `server` and `dungeon` and drops `autostart`, `testmap` and `party`. The start screen selects the same dungeon and `WorldMap.focus` zooms to 4× the full view, centred on the plot.
- **Offline**, the crypt computes its biome with the same generator the server uses to seed the world (`generateWorld()`, about 6 ms). An editor test map has no plot.

## Consequences

- Clearing now always leaves the dungeon when there is a plot. Party members who have not reached the exit stay; each player crosses on their own clear. There is no way to stay and keep exploring after clearing a placed dungeon.
- Offline mode has no world map, so the portal there only returns to the start screen.
- If `generateWorld` changes later, the offline crypt's biome follows the new code while an online server keeps its seeded world, so the two could differ (see [[0018-world-map-and-plots]]).
- When the camp exists, the portal should probably lead there instead of the start screen.
