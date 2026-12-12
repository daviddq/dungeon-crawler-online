---
tags: [history, session]
date: 2026-12-11
commits: b928aa8, 3612d9d, 510293a
---

# 2026-12-11 · Painted sprite sheets with Gemini

## Request

"Use Edge to open Gemini (I have Plus) and create nice graphics, consistent with the style, for the enemies and characters."

## What was done

- The browser that Claude's extension reports as "Chrome" is actually Edge, the only browser installed.
- The first attempt produced standalone concept art. The user rejected it: they wanted poses for the game's actions and situations (walking, attacking, front, side, back, casting). That led to the 4-strips-per-character format and the 4×4 atlas (see [[0005-painted-sprite-sheets]]).
- **Pipeline:** `tools/sprites/build_sheets.py` with `sheets.json` (see [[generating-sprites]]).
- **Engine integration:** view from the facing, mirrored side view, poses driven by events (see [[sprites]]).
- Sheets for the skeleton, warrior, mage and ranger. **The cleric was left without its actions strip**, because Gemini hit its daily image limit after about 25 images.
- The repo had been moved from `~/workspace/dungeons/` to `~/workspace/dungeon-crawler-online/`, and `npm install` was needed to fix the workspace links.
- A change made by the user directly was also committed: loading `style.css` with a `<link>` in `index.html` (`510293a`).
- Then the server and client were started with two Edge tabs for a two-player game, and everything was pushed.
- In a forked side chat, the user asked how to play multiplayer, including over the LAN (see [[local-development]]).

## Lessons

- Edge only allows one download per page load: reload before each download.
- Gemini sometimes answers in text; ask explicitly for an image.
- Exaggerated poses are needed for the attack to read at game size.

## Left pending

- The cleric's actions strip. Done in [[2026-12-12-cleric-and-production-update]].
