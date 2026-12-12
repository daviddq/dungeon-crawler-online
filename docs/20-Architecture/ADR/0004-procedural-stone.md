---
tags: [adr, rendering, art]
status: accepted
date: 2026-12-11
---

# ADR-0004: Procedural stone with real displacement

## Context

The first version used Canvas textures with a `bumpMap`. The user asked for masonry closer to modern dungeon crawlers and whether a *displacement map* could be used. They also offered to generate textures with Gemini.

## Decision

- **Generate the stone in code** (`client/src/render/stone.ts`), with no downloaded images. Each surface starts from a **height map**, and four consistent maps come out of it: color (with cavity occlusion baked in), normals, roughness and **displacement**.
- **Real displacement** at high quality: walls, floor and ceiling use subdivided geometry (walls 32×36, floor 20×20, ceiling 8×8) and a `displacementMap`.
- **No Gemini textures for the scene.** With displacement, color, normals and relief must come from the same height map and tile without seams, and a generated image cannot guarantee that. It also avoids licensing questions and downloads.
- Generation runs in a **Web Worker pool** while the menu is showing.
- **Selectable quality:** high (1024 px plus displacement) or low (512 px, normals only).

## Consequences

- **Mortar sits at height 0 along the edges of every texture**, so no cracks open between neighbouring tiles. Any change to the generator must keep that property.
- **Flat objects on the floor get covered by the relief.** The exit rune, the plates and the spike grate were hidden by the displaced stone. The tiles that hold them use `floorFlat`, the same floor without displacement. **Any new flat object on the floor has to be added to that list** in `DungeonRenderer.buildMap`.
- **Cost:** about 3.3 ms per frame on an RTX 4090 with static shadows, and about 8 ms when all 7 torches recompute their shadows at once. Low quality exists for modest GPUs.
- **Under grazing light, diagonal shadow bands appear** below each course of blocks. That is the real shadow of the protruding blocks. Lowering `displacementScale` softens it.
- Details in [[scene-rendering]].
