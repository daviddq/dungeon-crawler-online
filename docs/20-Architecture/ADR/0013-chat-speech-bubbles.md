---
tags: [adr]
status: accepted
date: 2026-12-14
---

# ADR-0013: Chat speech bubbles drawn in the scene

## Context

The user asked: "When a player writes something in the chat, I want their character to say that phrase in a bubble (speech balloon) above their head in the 3D view." The `CHAT` event already reached every player in the room, offline included, and was only shown in the HUD log.

Two things shaped the design:

- The view is first person, so the local player's character is never drawn. Offline, nobody else is in the scene either.
- The text has to stay readable when the speaker is several tiles away, and short and long messages need different reading times.

## Decision

- The bubbles are **client only**. The existing `CHAT` event carries everything they need, so the rules and the protocol do not change (still v3).
- Each bubble is a **Canvas texture on a Three.js sprite**, not a DOM overlay. It follows the entity with no per-frame projection, it is ordered with the other sprites, and it disappears with the entity.
- Other players' bubbles sit above their name and **grow with the distance** up to 4×, so they keep a roughly constant size on screen.
- The speaker's **own bubble is attached to the camera**, slightly below the centre of the screen. That way the speaker sees what they said, offline too.
- The lifetime depends on the length: 2.5 s plus 60 ms per character, between 3.5 and 10 s. A new message from the same player replaces the old bubble.

## Consequences

- Deploying it needs only the client.
- Like name labels, bubbles are drawn without a depth test, so they show through walls.
- The sizes and the lifetime are constants at the top of `DungeonRenderer.ts` and in `sprites.ts` (see [[scene-rendering]]). Tuning them needs no other change.
