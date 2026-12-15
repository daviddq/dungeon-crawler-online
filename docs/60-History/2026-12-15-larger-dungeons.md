---
tags: [history, session]
date: 2026-12-15
commits: 075d78b, 9e5da2b, fe90488
---

# 2026-12-15 · Larger dungeons (up to 128×128)

## Request

The user found the editor's 40×40 too small and asked why the rules stopped at 64×64. The answer was that the renderer had no chunking or culling. Task: let dungeons grow to about 128×128 without hurting the frame rate, and review the related limits: objects per kind, the editor canvas and minimap, AI pathing, and the size of the map sent in `WELCOME`. Measure before and after. Mid-session the user asked whether frustum culling, occlusion culling and portals were used.

## What was done

- **Baseline** on a generated 64×64 map (rooms and corridors, 45 torches), offline through the editor's test-map key, with GPU timer queries: 3.61 M triangles at every pose and about 6 ms of GPU per frame at high quality. Low quality drew 7.6 k triangles.
- **Renderer** (`DungeonRenderer.buildMap`): static geometry in 8×8-tile chunks of `InstancedMesh` sharing one geometry per face type. Fixed objects move into their tile's chunk. `updateChunks` hides chunks beyond the fog, keeps those behind the camera for shadows, and shows everything within range of a torch whose shadow map is being recomputed. Health bars hide beyond the fog. See [[0019-chunked-instanced-dungeon-geometry]].
- **After:** 64×64 high draws 0.22–0.48 M triangles in 1.3–1.8 ms of GPU; a 128×128 map (92 torches) 0.13–0.38 M in 0.9–2.2 ms, and its geometry builds in 17 ms. Low quality at 128×128: about 0.5 ms. The old client (from `HEAD`, on a second port) and the new one rendered the same images of the test crypt. The only visible change is that torch flames more than about 7.5 tiles away are no longer drawn.
- **Rules:** `MAX_MAP_SIZE` = 128 (and `MIN_MAP_SIZE` = 3) in `map.ts`; `MAX_OBJECTS_PER_KIND` 64 → 128. New test `packages/shared/test/map-size.test.ts`: the limit, a 128×128 corridor played from spawn to exit, and the object cap.
- **Editor:** `MAX_SIZE` is now `MAX_MAP_SIZE`, the size inputs go to 128, and the canvas container no longer uses flex centring, which made the left and top edges unreachable once the map overflowed. A hover redraw at 128×128 (1792 px canvas) takes about 5 ms.
- **Minimap:** on maps larger than 24 tiles it shows a 24×24 window that follows the player (at 64×64 the cells had become 3 px).
- **Reviewed, no change needed:** AI pathing is bounded by depth (`findPath` at most 24 steps, behind a Manhattan check), so the map size does not change its cost: about 0.1 ms per tick with 98 enemies on the 128×128 map. The `WELCOME` map is about 25 KB for that map, well under the 256 KB HTTP body limit even with 128 objects of each kind.
- Notes updated: [[scene-rendering]], [[map-format]], [[dungeon-editor]], [[controls-and-hud]], [[known-issues]], [[current-state]], [[roadmap]], [[README]].

## Decisions

- [[0019-chunked-instanced-dungeon-geometry]]: instanced chunks, culling at the fog, limits of 128 per side and 128 objects per kind.
- Occlusion culling and portals were not added: frustum and fog culling already bring the cost to a few hundred thousand triangles. Grid line-of-sight culling with smaller chunks remains possible if modest GPUs need it.

## Left pending

- **`STATE` carries every entity** (about 380 bytes each, 37 KB with 98 enemies). Sending only the entities near each player is on the [[roadmap]].
- Not deployed. Server and client should go together: an old client fails to load a map larger than 64×64.
- Not measured on modest hardware.
- The user asked for dungeon exits to become portals to their biome; the design still needs settling with them.
