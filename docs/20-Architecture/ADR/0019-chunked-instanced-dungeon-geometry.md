---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0019: Chunked, instanced dungeon geometry and 128×128 dungeons

## Context

The user asked why dungeons cannot be larger than 64×64 and found the editor's 40×40 too small. The limit came from rendering: `buildMap` merged every wall, floor and ceiling tile into one mesh per material for the whole map. At high quality each wall face is a 32×36-segment displaced plane and each floor slab 20×20, so a generated 64×64 test map already drew 3.6 million triangles every frame (about 6 ms of GPU time on an RTX 4090), whatever the camera saw. The merged meshes also held a full copy of every vertex, so 128×128 would have needed hundreds of megabytes and roughly 14 million triangles per frame.

In this crawler the view is short: the fog (`Fog(…, 3, 15)`) covers everything beyond 15 units of view depth (7.5 tiles), and the player light reaches about 4 tiles.

## Decision

- **Chunks:** the static geometry is split into chunks of `CHUNK_TILES` = 8×8 tiles. Each chunk is a group with one `InstancedMesh` per geometry and material (wall variants, floor variants, flat floor, ceiling, pit walls, pit bottom).
- **Instancing:** all faces of a kind share one `PlaneGeometry`; every face or slab is an instance with its own matrix. The displacement, normal and shadow shaders work unchanged with instancing.
- **Culling by fog:** every frame, `updateChunks` hides a chunk whose nearest point is beyond `VIEW_DEPTH` (fog end + 0.5) along the view direction. Fixed objects (torches, doors, levers, plates, spikes, chests, items, the exit rune, moving walls) are moved into the chunk of their tile so they hide with it; otherwise flames and glows, which ignore fog, would show through the hidden walls. Lights stay outside the chunks: hiding one would change the light count and recompile the shaders ([[0009-torch-light-pool]]).
- **Shadows stay right:** chunks behind the camera are not hidden (Three's frustum culling already skips them in the main pass), because they can still cast shadows from a nearby torch. When a torch light will recompute its shadow map in a frame (light reassigned, or `markShadowsNear`), every chunk within that light's range is shown for that frame, so the static shadow map never misses a wall.
- **Health bars** ignore fog too, so they hide beyond `VIEW_DEPTH`.
- **Limits:** with this in place the rules accept dungeons up to `MAX_MAP_SIZE` = 128 per side, and the editor uses the same maximum. `MAX_OBJECTS_PER_KIND` goes from 64 to 128.

## Consequences

- Measured on generated maps, high quality: 64×64 went from 3.61 M triangles and ~6 ms GPU per frame to 0.22–0.48 M and ~1.3–1.8 ms; a 128×128 map renders 0.13–0.38 M triangles in ~0.9–2.2 ms, and its geometry builds in about 17 ms. Cost now depends on what is near the camera, not on the size of the map.
- Shadow map updates are cheaper too: a cube shadow camera only draws the chunks inside its range instead of the whole merged mesh.
- A new fixed object added to `mapGroup` in `buildMap` is assigned to a chunk automatically by its position. A new **light** must stay a direct child of `mapGroup`. A new material that ignores fog must be hidden beyond `VIEW_DEPTH` some other way, as the health bars are.
- Changing the fog distance changes the culling distance (`FOG_FAR`).
- Torch flames ignore fog, so they used to show as small dots at the end of long corridors; now they hide with their chunk beyond about 7.5 tiles. Keeping them would mean drawing them through hidden walls. The old and new renderers were compared side by side on the test crypt and gave the same image.
- Occlusion culling (only the chunks the player can see, from the tile grid) is not done: frustum and fog culling already bring the cost to a few hundred thousand triangles.
- `STATE` still carries every entity: about 380 bytes each, so a map with 128 enemies sends about 50 KB per changed tick. Sending only the entities near each player is left as a follow-up.
