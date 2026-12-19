---
tags: [history, session]
date: 2026-12-14
commits: [2c97cef]
---

# 2026-12-14 · Chat speech bubbles

## Request

"When a player writes something in the chat, I want their character to say that phrase in a bubble (speech balloon) above their head in the 3D view." The bubble should be readable and visible to everyone in the room. It should go away after a few seconds that depend on the length, be replaced by a new message, wrap long texts, and work online and offline.

## What was done

- `sprites.ts`: `wrapText`, `speechBubbleTexture` (a parchment bubble with a tail, sized to the text) and `speechDurationMs`.
- `DungeonRenderer`: the `CHAT` event calls `showSpeech`. Other players get a bubble above their name that grows with distance and is lowered when they are close. The local player gets a bubble fixed to the camera. Bubbles pop in, fade out, get replaced by a newer message, and are freed together with their entity.
- Checked in the browser, against the local server and the Vite dev server:
  - offline, the own bubble shows a long wrapped message;
  - online with two tabs, the speaker's bubble shows for the other player both next to them and 5 tiles down a corridor;
  - the speaker sees their own bubble;
  - "Let's go!" replaces a long message and is gone after about 4 s;
  - no console errors.
- No protocol change.

## Decisions

- [[0013-chat-speech-bubbles]]: client-only Canvas sprites; own bubble on the camera; lifetime by length.

## Left pending

- Deployed on 2026-12-14 at `cc5216b`, together with the character name and the idle kick.
- Bubbles show through walls, like name labels.
- Two players standing close together can have overlapping bubbles.
