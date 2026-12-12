---
tags: [history, session]
date: 2026-12-11
commits: 50a3113, b804f07, bc0cfe9, 3ae93c7, 1e4f77e, bec8f16, b8ee5cc, 9457d50
---

# 2026-12-11 · Scaffold and playable prototype

## Request

A long brief in Spanish asked Claude to act as a senior architect and build phases 1 and 2 from scratch:

- an npm workspaces monorepo with strict TypeScript;
- a Supabase schema with RLS;
- shared logic;
- a Three.js client with a classic RPG HUD and a 12×12 test map;
- an authoritative WebSocket server with offline and online modes;
- a README with the roadmap.

It was to proceed on its own. The full vision is in [[vision]].

## What was done

- **Scaffold and prototype,** as described in [[architecture]]. The build passed, 8 tests passed, and the game was played offline (lever, combat, plates, exit) and online with two tabs.
- **Fixes during testing:**
  - lighting was too orange and overexposed;
  - turns were lost because of the one-slot input buffer, which became a queue of 3;
  - `PCFSoftShadowMap` is deprecated and was replaced by `PCFShadowMap`.
- **Controls** (user request): key labels on the d-pad buttons, and turn and strafe swapped, with the choice configurable. Default "A/D turn"; "Q/E turn" as the classic option. See [[controls-and-hud]].
- **Textures** (user request: closer to a modern dungeon crawler, using displacement if possible). The user offered Gemini, but the stone was made procedural with real displacement, in a Web Worker pool, with selectable quality. See [[0004-procedural-stone]].
- **Bug reported by the user:** the exit rune showed only over the floor joints, because the relief covered it. Fixed with `floorFlat`.
- **Git:**
  - 8 commits, first on `feat/initial-scaffold`, then renamed to `main` once the user said they work on their own and integrate on `main`;
  - LF line endings enforced with `.gitattributes` and `.editorconfig`;
  - remote on GitHub (public).

## Decisions

- [[0001-npm-workspaces-monorepo]], [[0002-shared-simulation]], [[0003-authoritative-ws-server]], [[0004-procedural-stone]].
- Work on `main`, small commits with no co-author line, ask before pushing (see [[conventions]]).

## Left pending

- Nothing from the session itself. The phases after 2 are in the [[roadmap]].
