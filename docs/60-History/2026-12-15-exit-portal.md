---
tags: [history, session]
date: 2026-12-15
commits: c85e4fd, 81177e9, f164f39, 7004b6f
---

# 2026-12-15 · Exit portal back to the plot

## Request

After the larger-dungeons work (and a question about portal culling), the user asked for dungeon exits to be portals to their biomes. Asked what crossing should do, they chose **back to the dungeon's plot on the map**.

## What was done

- **Protocol and server:** `RoomInfo.plot` (`{ x, y, biome }` or `null`) in `WELCOME`. `RoomManager.open` looks it up on every join through two new repository queries (`getDungeonPlot`, `getWorldBiome`), so a dungeon moved while an instance is open is reported correctly. The crypt is at `OFFICIAL_CRYPT_TILE`. Optional field, no version bump. New test in `rooms.test.ts`: crypt, dungeon with a plot, dungeon without one, and a plot moved while the instance stays open.
- **Renderer:** `buildMap(map, biome)`. With a biome, `buildExit` adds a standing swirl sprite (`portalTexture`, not tone mapped) and 14 rising motes, and colours the ring, glow and light with `PORTAL_PALETTES`. Without one, the blue rune is unchanged.
- **Crossing:** on the first clear, the victory panel names the biome and plot. 3.5 s later the screen fades to the biome colours, the connection closes (code 1000) and the start screen loads with `?plot=x,y`, the dungeon still selected. `WorldMap.focus` zooms to 4× the full view on the plot once the world has loaded.
- **Offline:** the crypt's biome comes from `generateWorld()` (Bosque at 64,64, the same as the seeded server). Editor test maps have no plot.
- [[0020-exit-portal-to-the-plot]] records the decision.
- **Second pass, after the user's feedback:** the user had pictured a floating spiral of magic with a view of the destination in its centre (a meadow, a castle, a mine, a beach…), not just a coloured swirl. The portal moved to `render/portal.ts`: five scenes painted in canvas (meadow, dwarven mine, castle in the snow, erupting volcano, beach with a palm tree), a hollow spiral in two layers turning opposite ways, sparks drawn in from the rim, a slow bob, and a group that turns to face the camera. Checked in the browser for all five biomes by rebuilding the crypt with each one from the console; the first volcano was too dark and the window too small, both fixed.
- **Third pass:** at the user's request, the views were generated with Gemini in their Brave (one chat, five square illustrations in the same style; prompts in [[generating-sprites]]). They are 512×512 WebP in `public/portals/` (33–58 KB each), built by `tools/portals/build_portals.py`, and `portalViewTexture` swaps them in when loaded, keeping the canvas scene as a fallback. `staticwebapp.config.json` excludes `/portals/*` from the navigation fallback and caches it for a day, like `/sprites/*`.

## Checks

- Browser, offline crypt: green forest portal; clearing fades and returns to the start screen.
- Browser, in-memory server on another port: the online crypt reports `FOREST` at (64,64); a 5×3 test dungeon's validation run has `plot: null`, keeps the rune and stays; once placed on a volcano plot (93,77) it shows an orange portal with embers, and crossing opens the start screen zoomed onto that plot with the dungeon selected.
- `npm run build` passes; `npm test`: 39 shared, 36 server.

## Deployment

At the user's request, everything pending went out together on 2026-12-15: the world map and plots, dungeons up to 128×128 and the exit portal (`aa0ff41`, pushed to `origin/main`).

- Database dump first, with `backup.sh` on vm-core (`dungeon-2026-12-15.dump`). Production had 1 published dungeon and an empty `world_tiles`.
- Server: `git archive` to vm-core and `docker compose up -d --build`. The log shows `[db] Mundo sembrado`; `world_tiles` has 16,384 rows and "Primera pruebas" sits on plot (60, 61). No migrations, no new variables, protocol still v3.
- Client: production build and `deploy-static.sh dungeons`. The live site serves `main-JwjzPpFY.js`, the five `portals/*.webp` (200, `image/webp`) and the sprite sheets, and the start screen shows the world map.
- `/health` returns `ok: true` with `"database":"postgres"`. No game was played in production.

## Pending

- When the camp exists, the portal should lead there instead of the start screen.
- Offline mode has no world map, so its portal only returns to the start screen.
