---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0018: A 128×128 generated world, and plots chosen by the author

## Context

Phase 4 starts the world map: a 2D map by biome on top of `world_tiles`, with a limited number of plots for player dungeons (see [[vision]]). The table had existed since phase 3 with nothing using it. The old Supabase seed was a 32×32 world with hand-drawn biome zones. The user found that size, and the 40×40 editor limit, too small, and chose a 128×128 world. They also decided that the author picks the plot after publishing, rather than the server assigning one.

## Decision

- **The world is generated, then stored.** `generateWorld(seed)` in `packages/shared/src/world.ts` is pure and deterministic: snow to the north and heat to the south with noise, a coast along the edge, mountains where elevation is high, and the volcano where it is also hot. The server seeds `world_tiles` **once**, at startup, when the table is empty (`Repository.seedWorld`). From then on the database is the source of truth, and the client receives the world through `GET /api/world`. The seed is code, not a migration, so the generator can change without editing a published migration; an already seeded world is never regenerated.
- **Size 128×128, one plot per 8×8 cell:** 255 plots, at least 3 tiles apart. The centre cell holds the official dungeon, the test crypt, instead of a plot.
- **The author chooses the plot.** Only the owner of a **published** dungeon can place it on a free plot (`PUT /api/dungeons/:id/plot`), move it to another, or leave it (`DELETE`). A dungeon has at most one plot (`unique (tile_x, tile_y)` already enforced that a plot holds one dungeon).
- **A plot stays with its dungeon** when the dungeon is edited (and so unpublished) or unpublished by moderation. The map shows such a plot as reserved. Plots are released by leaving them, deleting the dungeon or deleting the account; rent and expiry come later.
- **Dungeons published before the world existed** get the free plots nearest the centre when the world is seeded, most cleared first, so they do not vanish from the map.
- **The start screen keeps its dungeon list** next to the map: drafts, unpublished dungeons, dungeons without a plot and linked dungeons have no place on the map.

## Consequences

- Changing `generateWorld` does not touch an existing world. To apply it, `world_tiles` would have to be emptied, which detaches every dungeon from its plot (`on delete set null`).
- `GET /api/world` sends one character per tile for biome and type (about 33 KB of JSON before compression). The server caches the terrain in memory after the first read; the taken plots are read on every request.
- `GET /api/dungeons` now returns up to 500 dungeons, so that every placed dungeon fits on the map.
- Plot rent (`expires_at`) and the camp are still open, see [[roadmap]].
