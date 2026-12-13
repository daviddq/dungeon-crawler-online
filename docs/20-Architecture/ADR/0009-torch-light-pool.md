---
tags: [adr]
status: accepted
date: 2026-12-13
---

# ADR-0009: A fixed pool of torch lights

## Context

The user reported: "He añadido algunas antorchas y ahora no se muestra los muros". Each torch had its own `PointLight` with a cube shadow map. Every shadow map takes one texture unit in the fragment shader, and the stone material already uses three (colour, normal, roughness). WebGL guarantees only 16, so with more than about 13 torches the stone shader failed to compile ("FRAGMENT shader texture image units count exceeds MAX_TEXTURE_IMAGE_UNITS(16)"): walls, floor and ceiling vanished and only the sprites were left. The map format puts no limit on torches, and the editor lets anyone place dozens.

## Decision

- A torch is only a visual (bracket, flame, glow). The real lights are a **pool of at most 8 shadow-casting point lights** (`MAX_TORCH_LIGHTS`), created per map as `min(8, torches)`.
- Every time the camera moves half a unit, the pool is assigned to the torches nearest the camera. A light that stays on a wanted torch keeps it; the others fade out, jump to a wanted torch without light, recompute their shadow map once and fade in (`TORCH_FADE_SPEED`, about a quarter of a second).
- The number of lights never changes while a map is loaded, so Three.js never recompiles shaders when lights are reassigned.

## Consequences

- Maps with any number of torches render, and the cost per pixel is capped at 8 torch lights plus the player light and the exit light.
- Distant torches beyond the nearest 8 show their flame but light nothing; with light range 11 and fog ending at 17 this is hard to notice.
- Any new shadow-casting light or texture added to the stone material eats into the same 16-unit budget: stone (3) + 8 torch shadows leaves 5.
