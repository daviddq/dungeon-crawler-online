---
tags: [history, session]
date: 2026-12-14
commits: [058ea7e]
---

# 2026-12-14 · Editor: chest front under the cursor

## Request

"En el editor de mazmorras, un punto indica la orientación de los elementos (el cofre, por ejemplo). Cuando la celda tiene el cursor encima, éste impide ver ese punto"

## What was done

- The cursor tint was a white fill drawn over every object, and it washed out the small yellow dot. It is now drawn beneath the objects, right after the grid, with only a thin white outline on top.
- The selection outline, drawn 2 px inside the tile, also covered half the dot. Chest fronts are now drawn last, after the selection, problem and cursor outlines. The dot is a little larger (at least 2 px) and has a dark ring.
- Checked in the browser: a hovered chest, a selected chest, and a selected chest under the cursor all show their dot. The test chests were deleted afterwards.
- Vault: [[dungeon-editor]].

## Decisions

- None.

## Left pending

- Deployed on 2026-12-14: client only (no server change), bundle `editor-fhnFNQTf.js`.
