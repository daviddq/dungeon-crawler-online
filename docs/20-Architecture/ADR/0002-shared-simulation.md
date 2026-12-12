---
tags: [adr, architecture, network]
status: accepted
date: 2026-12-11
---

# ADR-0002: The same simulation on the server and in the browser

## Context

The brief asked for switching between an **offline mode**, for quick testing, and an **online mode** against the server. Two implementations of the rules, one per mode, would drift apart.

## Decision

The `DungeonSimulation` class in `packages/shared` is the **only** implementation of the rules:

- **Online:** `Room`, on the server, creates it and advances it at 20 Hz.
- **Offline:** `OfflineConnection`, in the browser, creates its own instance and advances it on a timer.

Both connections implement `GameConnection` (`packages/client/src/net/connection.ts`), and the rest of the client does not tell them apart.

## Consequences

- Offline mode is an **exact test bench** for the server. What works offline works online, apart from latency.
- The simulation has to be **pure**: no DOM or Node, the clock is injected (`now`) and so is randomness (`rng`, mulberry32). That also makes it testable (see [[simulation]]).
- The future editor can use offline mode for "try this dungeon" with nothing extra to write (see [[roadmap]]).
- The mode comes from `?mode=online|offline`, then `VITE_GAME_MODE`, and otherwise defaults to offline. Production builds use `online`.
