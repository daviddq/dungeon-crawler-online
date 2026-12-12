---
tags: [adr, architecture, network, server]
status: accepted
date: 2026-12-11
---

# ADR-0003: Authoritative server on `ws` at 20 Hz

## Context

The brief allowed `ws` or Colyseus and asked for a 10 to 20 Hz tick, enough to check cooldowns and move the AI. Movement is grid-based: there is no continuous physics to synchronize.

## Decision

- **Plain `ws`, no framework.** The protocol is our own JSON, defined and validated in `shared/protocol.ts` (see [[network-protocol]]). Colyseus would add its own state schema and room lifecycle, which this volume does not need.
- **20 Hz tick** (`TICK_RATE_HZ`). Commands are applied **when they arrive**, without waiting for the next tick, and the server replies at once so the controls feel responsive.
- **Full snapshot only when something changed** (`consumeDirty`). Events are sent separately.
- **No client-side prediction:** the 150 ms interpolation hides latency on a LAN.
- **Input is untrusted:** `parseClientMessage` validates every message. On top of that the server enforces a minimum step interval (170 ms, with 40 ms tolerance), 30 messages/s per connection, 4 KB per message, and 10 s to send `JOIN`.

## Consequences

- With high latency the controls will feel late. Prediction with reconciliation is in phase 5 of the [[roadmap]].
- A full snapshot is cheap with 12×12 tiles and few entities. Large maps or many entities will need deltas.
- Client and server must agree on `PROTOCOL_VERSION`, or the server rejects the `JOIN`. When it changes, deploy both (see [[deployment]]).
