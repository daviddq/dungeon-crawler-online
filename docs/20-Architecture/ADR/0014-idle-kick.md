---
tags: [adr]
status: accepted
date: 2026-12-14
---

# ADR-0014: Kick idle players

## Context

After the 2026-12-14 deployment, the user reported: "El usuario 'Perraco' se quedó logueado". A tab left open from before the restart reconnected on its own 8 s later, and its player was still in the test crypt half an hour later.

The heartbeat only closes dead connections. A browser answers WebSocket pings even when nobody is looking at the tab, and the client reconnects automatically after any drop. So a forgotten tab kept one of the 4 slots of its room indefinitely, came back after every deployment, and sent a join notice each time ([[join-notifications]]).

## Decision

- The server kicks a player who sends **no command** (move, turn, interact, skill or chat) for `IDLE_TIMEOUT_MINUTES`. The default is 15; `0` turns it off. It applies to every room, validation runs included.
- The check runs in the room's tick. The kicked player gets a log line saying why, then an `ERROR`, and the socket is closed with code 4001. The other players see "X se ha desconectado por inactividad."
- The current client already treats `ERROR` as final: it stops reconnecting and asks to reload. So the client and the protocol do not change.

## Consequences

- A forgotten tab leaves after 15 minutes at most, and a server restart no longer brings ghosts back for good.
- A player who stays still for 15 minutes, for example waiting for a friend without touching anything, is kicked and has to reload the page. Turning or chatting is enough to stay.
- The server log names who leaves: "X sale" and "X expulsado por inactividad".
