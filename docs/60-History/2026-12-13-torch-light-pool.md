---
tags: [history, session]
date: 2026-12-13
commits: [bcfad36]
---

# 2026-12-13 · Walls disappearing with many torches

## Request

"He añadido algunas antorchas y ahora no se muestra los muros".

## What was done

- Reproduced it with the test crypt and 37 torches: the console showed "FRAGMENT shader texture image units count exceeds MAX_TEXTURE_IMAGE_UNITS(16)", and walls, floor and ceiling were gone. Each torch had its own shadow-casting light, and each shadow map takes a texture unit.
- `DungeonRenderer` now keeps a pool of at most 8 torch lights and assigns them to the torches nearest the camera, with a short fade when a light changes torch. Torches keep their flame and glow everywhere.
- Checked in the browser with 37 torches: the crypt renders, the lights follow the player through the map, and there are no shader errors.

## Decisions

- [[0009-torch-light-pool]]: a fixed pool of lights instead of one light per torch.

## Left pending

- Deployed on 2026-12-13 at `9002baf`, together with [[2026-12-13-lighting-and-moving-walls]].
