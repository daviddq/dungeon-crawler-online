---
tags: [history, session]
date: 2026-12-13
commits: [03b2412, bd65829]
---

# 2026-12-13 · Brighter surroundings and moving walls

## Request

- "In general, the lighting is very, very poor. Could it be raised slightly across the board, without revealing anything beyond 3 or 4 tiles?".
- "can we have a mechanic where a wall slides back (when a plate, lever or other element is triggered), revealing part of the dungeon?"

## What was done

- **Lighting:** the player light goes from intensity 3.4, range 7.5 to 6.5, range 8.5, with a softer decay, so its range caps what you see without torches at about 4 tiles. The ambient fill goes from 0.55 to 0.8, and the fog from 2.5–17 to 3–15 so distant corridors stay dark. Compared in the test crypt before and after.
- **Moving walls** (`kind: "WALL"` doors):
  - Shared: validation, initial state (an unlinked one is always closed), blocks sight, `F` does not open it, its own log messages, lint error with a key and warning without triggers, two new tests.
  - Client: a stone block that slides back away from the camera and sinks into the floor, with a slight rumble; drawn as a wall in the minimap and left out of the HUD; no interaction hint.
  - Editor: a 🧱 Moving wall brush, the type in the door inspector (only conditions for walls), a dashed block on the canvas.
- Checked in the browser: closed wall looks and maps like a wall, `F` says "Just stone... or is it?", a lever opens it, a `HOLD` plate opens it and closes it again (rises and slides forward), no console errors. Build and tests pass (shared 25, server 4).

## Decisions

- [[0010-moving-walls]]: a third door kind instead of a new tile type.

## Left pending

- Deployed on 2026-12-13 at `9002baf`, server and client together.

## Follow-up on 2026-12-14

- "the direction in which the moving wall slides depends on the player's orientation when stepping on the plate. This is wrong": moving walls now have a `slide` direction in the map, chosen in the inspector ("Slides back toward") and shown as an arrow on the canvas, with a default pointing into the rock.
- "the player can enter the area occupied by the wall while it is moving": the tile now stays blocked for `MOVING_WALL_MS` while the wall moves.
- Checked in the browser: the wall slides east as set in the map; walking into it during the movement says "The way is shut."; after it sinks the tile can be entered. Shared tests: 26.
- Deployed on 2026-12-14 at `f972deb`, server and client together.
