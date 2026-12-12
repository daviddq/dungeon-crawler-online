---
tags: [adr, art, sprites]
status: accepted
date: 2026-12-11
---

# ADR-0005: Characters as sprite sheets painted with Gemini

## Context

Enemies and characters were procedural sprites drawn on a Canvas. The user asked for nicer art, consistent with the style, made with Gemini on their Plus account from Edge. They rejected standalone concept art: the characters needed "poses matching the game's actions and situations (walking, attacking, from the front, side, back, casting...)".

## Decision

- Each character is a **billboard** animated from a **4×4 atlas of 512×768 cells**, stored as WebP:
  - **Rows 0, 1 and 2:** front view, side view (facing right) and back view. In each row the columns are idle, step A, step B and attack.
  - **Row 3:** actions, seen from the front.
    - Skeleton: wind up, get hit, fall apart, dead.
    - Classes: block, cast, get hit, fallen.
- The strips are generated in **Gemini** and processed by a **reproducible pipeline**, `tools/sprites/build_sheets.py`, configured in `sheets.json`. Each character has 4 strips at 16:9 with 4 figures each, on a **magenta** background (#FF00FF). The pipeline removes the background, separates the figures, matches scale and foot line, and assembles the atlas.
- The **originals** (`art/raw/`) and previews (`art/preview/`) are **not versioned**. Only the final atlases, in `packages/client/public/sprites/`, are.
- The left-facing view is not painted: the client **mirrors** the right-facing one.

## Consequences

- The raw strips exist only on the local machine. **If `art/raw/` is lost, the atlases cannot be rebuilt;** the strips would have to be generated again in Gemini. Back that folder up.
- Gemini has a **daily image limit**: about 25 a day on Plus, going by the first session. In long conversations it also stops generating unless the "Images" tool is turned on. See [[generating-sprites]].
- Entities with no registered sheet fall back to the old procedural sprite (`render/sprites.ts`).
- Each new enemy or class costs 4 Gemini images plus its registration in `spriteSheets.ts`. Details in [[sprites]].
