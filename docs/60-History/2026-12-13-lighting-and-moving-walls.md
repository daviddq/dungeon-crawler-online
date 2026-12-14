---
tags: [history, session]
date: 2026-12-13
commits: [03b2412, bd65829]
---

# 2026-12-13 · Brighter surroundings and moving walls

## Request

- "En general, la iluminación es muy muy pobre ¿se podría subir ligeramente de forma global, sin llegar a revelar más allá de 3 o 4 cuadrículas".
- "¿podemos tener una mecánica en la que un muro se desplaza hacia atrás (al accionar una placa, palanca u otro elemento) revelando parte de la mazmorra?"

## What was done

- **Lighting:** the player light goes from intensity 3.4, range 7.5 to 6.5, range 8.5, with a softer decay, so its range caps what you see without torches at about 4 tiles. The ambient fill goes from 0.55 to 0.8, and the fog from 2.5–17 to 3–15 so distant corridors stay dark. Compared in the test crypt before and after.
- **Moving walls** (`kind: "WALL"` doors):
  - Shared: validation, initial state (an unlinked one is always closed), blocks sight, `F` does not open it, its own log messages, lint error with a key and warning without triggers, two new tests.
  - Client: a stone block that slides back away from the camera and sinks into the floor, with a slight rumble; drawn as a wall in the minimap and left out of the HUD; no interaction hint.
  - Editor: a 🧱 Muro móvil brush, the type in the door inspector (only conditions for walls), a dashed block on the canvas.
- Checked in the browser: closed wall looks and maps like a wall, `F` says "Solo es piedra... ¿o no?", a lever opens it, a `HOLD` plate opens it and closes it again (rises and slides forward), no console errors. Build and tests pass (shared 25, server 4).

## Decisions

- [[0010-moving-walls]]: a third door kind instead of a new tile type.

## Left pending

- Deployed on 2026-12-13 at `9002baf`, server and client together.

## Follow-up on 2026-12-14

- "la dirección en la que se desplaza el muro móvil depende de la orientación del jugador al pisar la placa. Esto es incorrecto": moving walls now have a `slide` direction in the map, chosen in the inspector ("Retrocede hacia") and shown as an arrow on the canvas, with a default pointing into the rock.
- "el jugador puede penetrar en la zona ocupada por el muro mientras éste se está moviendo": the tile now stays blocked for `MOVING_WALL_MS` while the wall moves.
- Checked in the browser: the wall slides east as set in the map; walking into it during the movement says "El paso está cerrado."; after it sinks the tile can be entered. Shared tests: 26.
- Not deployed yet; server and client must go together, because old servers drop `slide` when saving.
