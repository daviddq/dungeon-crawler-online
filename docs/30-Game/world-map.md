---
tags: [game, world]
code: packages/shared/src/world.ts, packages/client/src/ui/worldMap.ts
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

- **Drag** to move, **mouse wheel** to zoom in (up to 28 px per tile). The view never leaves the world.
- **Markers:** a gold diamond for the official dungeon, orange dots for published dungeons, outlined squares for free plots and dark squares for reserved ones (a dungeon that holds the plot but is not published right now). Names show once zoomed in.
- **Hovering** shows what is under the pointer and its biome. **Clicking** a dungeon selects it in the list below.
- The list stays for drafts, unpublished dungeons and dungeons without a plot.
- **Back from a dungeon:** the exit portal opens the start screen with `?plot=x,y` and the dungeon still selected. `WorldMap.focus` zooms to 4× the full view, centred on that plot, as soon as the world has loaded ([[0020-exit-portal-to-the-plot]]).

## Placing a dungeon

1. Publish it: clear it online from the editor (see [[dungeon-editor]]).
2. Select it on the start screen while signed in. Its line says it has no plot.
3. **Elegir parcela en el mapa:** free plots turn green. Click one and confirm.
4. **Cambiar de parcela** moves it; **Dejar la parcela** takes it off the map.

Only published dungeons can take a plot. Editing a dungeon unpublishes it but keeps its plot, shown as reserved until it is cleared again.

## Not built yet

- Plot rent and expiry (`expires_at`), with a timer that releases plots.
- The camp or hub before entering a dungeon.
- Characters walking the world map (`characters.world_x/world_y`).
