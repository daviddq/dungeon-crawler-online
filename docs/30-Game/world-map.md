---
tags: [game, world]
code: packages/shared/src/world.ts, packages/client/src/ui/worldMap.ts, packages/client/src/ui/mapAmbience.ts
---

# World map

The world is the first of the three levels in the [[vision]]: 2D world map → camp → 3D dungeon. Since 2026-12-15 the map is on the start screen in online mode. The decisions are in [[0018-world-map-and-plots]].

## The world

| | |
|---|---|
| Size | 128×128 tiles (`WORLD_SIZE`), generated from `WORLD_SEED` |
| Biomes | Coast (`COAST`) along the edge, snowlands (`SNOW`) to the north, the volcano (`VOLCANIC`) to the south, mountains and dwarven mines (`MOUNTAIN`) where the land is high, forest (`FOREST`) elsewhere |
| Plots | One per 8×8 cell (`PLOT_CELL`), placed pseudo-randomly inside the cell and never on its border: 255 plots, at least 3 tiles apart |
| Official dungeon | The test crypt, at the centre (`OFFICIAL_CRYPT_TILE`, 64, 64) |

## The map on the start screen

The map is the menu ([[0021-the-map-is-the-menu]]). It fills the screen and starts centred on the selected dungeon.

- **Drag** to move, **mouse wheel** or the **− / +** buttons to zoom (up to 28 px per tile). The centre of the screen never leaves the world, so dungeons on the coast can be centred too.
- **Markers:** a gold diamond for the official dungeon and orange dots for published dungeons, with their names from 5 px per tile. **Clicking** one flies the camera to it and opens its popup ([[0022-living-map-and-dungeon-popup]]). A click on empty map closes it.
- **Ambience:** clouds that thin out when zooming in, waves, embers, snow glints and birds. It can be turned off in ⚙ and follows the system by default.
- **Plots are only drawn while choosing one:** green for free, dark for reserved (a dungeon that holds the plot but is not published right now). Hovering one shows its biome and position.
- **"Ver como lista"** has every published dungeon, including those without a plot.
- **Back from a dungeon:** the exit portal opens the start screen with `?plot=x,y` and `?dungeon=<id>`. `WorldMap.focus` zooms to 4× the full view, centred on that plot, as soon as the world has loaded ([[0020-exit-portal-to-the-plot]]).
- **Offline or with the server down,** the map is generated in the browser and only has the crypt.

## Placing a dungeon

1. Publish it: clear it online from the editor (see [[dungeon-editor]]) or with **Crear → Jugar y publicar**.
2. Open **Crear** while signed in. The dungeon says it has no plot.
3. **Elegir parcela:** the map shows the free plots in green. Click one and confirm.
4. **Cambiar de parcela** moves it; **Dejar la parcela** takes it off the map.

Only published dungeons can take a plot. Editing a dungeon unpublishes it but keeps its plot, shown as reserved until it is cleared again.

## Not built yet

- Plot rent and expiry (`expires_at`), with a timer that releases plots.
- The camp or hub before entering a dungeon.
- Characters walking the world map (`characters.world_x/world_y`).
