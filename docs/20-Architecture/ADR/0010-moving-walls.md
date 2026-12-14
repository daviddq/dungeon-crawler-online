---
tags: [adr]
status: accepted
date: 2026-12-13
---

# ADR-0010: Moving walls as a third door kind

## Context

The user asked: "¿podemos tener una mecánica en la que un muro se desplaza hacia atrás (al accionar una placa, palanca u otro elemento) revelando parte de la mazmorra?". Doors already had everything this needs: a tile that blocks movement while closed, conditions on levers and plates (`lockedBy`, `logic`, `!id`), timers, and the rule that a door does not close on an entity.

## Decision

- A moving wall is a door with `kind: "WALL"` on a floor tile, not a new tile type. It reuses the door conditions and the `DOOR` event, so the map format stays `version: 1` and the protocol stays v3.
- It must be linked: it cannot have a key (validation error), and without triggers lint warns that it never moves. It is never manual, and `F` on it does not reveal it.
- It blocks sight like a wooden door.
- It is a **secret** on the client: drawn as a wall in the minimap while closed, left out of the HUD door count, no interaction hint.
- The wall slides back in a **direction stored in the map** (`slide`), chosen in the editor. When it is missing, `defaultWallSlide` points away from the wall's first open neighbour (N, E, S, W), into the rock. A first version picked the axis away from the camera, which made the direction depend on where the player was looking; the user rejected it: "el muro debe desplazarse siempre en la dirección predefinida".
- **The tile stays blocked while the wall moves.** Opening sets `movingUntil = now + MOVING_WALL_MS` (2.6 s); until the simulation clears it, the tile blocks movement and sight. The client animation lasts the same time. Closing blocks at once, and still waits for the tile to be empty.

## Consequences

- The reachability lint counts a moving wall as openable, like any door; the "never moves" warning covers an unlinked one.
- Anything that checks "is this a wall" by tile type (torch placement, door orientation in the renderer) sees a moving wall as floor.
- A deployment needs server and client together: an old server rejects `kind: "WALL"` when saving.
