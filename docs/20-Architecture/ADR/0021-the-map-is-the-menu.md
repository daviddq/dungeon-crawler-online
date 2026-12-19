---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0021: The map is the menu, and newcomers only choose a character

## Context

The start screen had grown to nine blocks in one column: name, class, mode and server URL, account, map and dungeon list, party, controls and graphics. Online at 1280×800 it was 1454 px tall, with the enter button at 1351 px. It mixed what a player, a dungeon author, an admin and a developer need. The user found it confusing for someone arriving for the first time and asked for proposals. Of three (the map as the menu, a cover page with one button, a three-step wizard) they chose the first.

## Decision

- **First visit: only the character.** Name, class with a hint of what to expect, and **Play**, which enters the dungeon directly: the crypt, or the one in the link. "First visit" means no saved name (`dungeon.playerName`) and none in the URL.
- **Afterwards the menu is the world map**, full screen. A card shows the selected dungeon, with **Enter** as the only prominent button. This is the first level of the flow in the [[vision]] and where the exit portal already led ([[0020-exit-portal-to-the-plot]]).
- **Public play is the default.** "Play with friends" unfolds the private group and the code. An invite link replaces **Enter** with "Join the party".
- **Everything for authors is behind "Create"**: the editor, the account, the author's dungeons with their state, publishing a draft, and plots. Free plots are only drawn while choosing one.
- **The account is never in the way of playing.** It is in "Create", and behind "I already have an account" on the first visit.
- **Graphics and keys are in ⚙.** Moderation shows only to admins, on the card and in the list.
- **Mode and server URL left the interface.** They are still set with `?mode=`, `?server=` and the `VITE_*` variables.
- **If the first attempt to enter fails**, the player lands on the map with the reason, so a newcomer with an expired invite is not stuck.

> The card became a popup on the clicked dungeon in [[0022-living-map-and-dungeon-popup]].

## Consequences

- `main.ts` only wires modules; each concern has its own file in `src/start/` (see [[client]]).
- Production players can no longer switch to offline mode from the screen. Local development needs `?mode=online` when `VITE_GAME_MODE` is `offline`.
- Without a server the map still shows, generated in the browser by `generateWorld()` with only the crypt. It matches the seeded world only while the generator does not change (see [[0018-world-map-and-plots]]).
- With few published dungeons the map looks empty. The list ("View as list") is the alternative, and the only place for published dungeons without a plot.
- When the camp exists, it goes between the card and the dungeon, and replaces "Play with friends".
