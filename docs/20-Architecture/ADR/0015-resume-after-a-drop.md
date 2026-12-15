---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0015: Hold dropped players and resume them with a token

## Context

Since 2026-12-12 the client reconnects on its own, but the server treated every reconnection as a new player: new id, back at the spawn point, loot and the "cleared" flag lost, and a reset dungeon if the room had emptied. The roadmap listed "reconnection without losing your place" as a loose end, suggesting that the account could identify the returning player.

## Decision

- **A resume token, not the account.** Every `WELCOME` carries a random `resumeToken` (24 bytes, base64url) and `resumed`. The client keeps the token in memory and sends it as `JOIN.resume` when it reconnects. Guests can play, so tying this to accounts would leave them out. A player who entered with an account must resume with the same account.
- **The room holds a dropped player** for `RECONNECT_GRACE_SECONDS` (60 by default). The entity stays where it was and keeps its slot, but it is marked `away` in the simulation (`setPlayerAway`): enemies drop it as a target and do not attack it. The others see "X ha perdido la conexión." and "X ha vuelto.".
- **Clean closes leave at once.** Close codes 1000 and 1001 (the client's `dispose()`, closing or reloading the tab) remove the player without waiting. Any other close is treated as a drop.
- **A half-open old socket is replaced.** If the server has not yet noticed the drop when the resume arrives, the old socket is closed with 4002 and its later close event is ignored.
- **No protocol bump.** The new fields are optional and old clients ignore them.

## Consequences

- A network blip of up to a minute, or a heartbeat timeout, no longer costs the player their place, loot or the cleared flag.
- A room stays alive, ticking, while it only holds away players; it empties when the last one expires.
- A server restart still loses every room: the token only lives in the server's memory and in the open tab.
- An away player keeps blocking its tile and pressing any plate it stands on for up to a minute.
- `Room` now tracks players by id and sockets separately (`players`, `bySocket`), and `disconnect(ws, code)` replaces `leave(ws)` in the WebSocket close handler.
