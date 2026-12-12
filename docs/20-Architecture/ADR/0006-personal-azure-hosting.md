---
tags: [adr, deployment, infrastructure]
status: accepted
date: 2026-12-12
---

# ADR-0006: Server on vm-core, client on Static Web Apps

## Context

The user wanted the game published so it could be played online. It is a **personal project**: "I don't want to use company resources". The organization's policy forbids external hosting unless the CTO approves it, and the user **confirmed the exception** for this project on 2026-12-12. They have personal Azure infrastructure, described in the `~/workspace/azure` repo: a `vm-core` VM running Docker and Traefik, Static Web Apps Free, and a budget of 45 €/month of MSDN credit.

## Decision

| Part | Where | URL |
|---|---|---|
| Server (`packages/server`) | `dungeon` container on `vm-core`, behind Traefik, with TLS from the wildcard certificate | `wss://dungeons-ws.daviddiaz.es` |
| Client (`packages/client`) | Static Web Apps Free, `swa-dungeons` in `rg-web-weu` | https://dungeons.daviddiaz.es |

- **The server does not go on Supabase Edge Functions.** They are short-lived and share no state, and the server keeps a room in memory with a 20 Hz simulation.
- The image is built **on the VM** from a `git archive` of the repo, using the multi-stage `packages/server/Dockerfile`, which only builds `shared` and `server`. The memory limit is 256 MB; about 20 MB is used at idle.
- The client is built with `VITE_GAME_MODE=online` and `VITE_SERVER_URL=wss://dungeons-ws.daviddiaz.es`. Offline mode is still available with `?mode=offline`.
- **DNS on Cloudflare, *DNS only*:** an `A dungeons-ws` record points to the VM's IP and a `CNAME dungeons` points to the SWA host. With the proxy on, Azure cannot validate the SWA domain.

## Consequences

- **Do not use `*.internalweb.gameco.biz`** or any other company resource for this project.
- Extra cost: none. The container fits on the existing VM and the SWA is on the Free tier.
- The operating procedure lives in the `azure` repo, in the note `docs/20-Services/dungeon.md`. [[deployment]] summarizes it.
- Future persistence will also live on vm-core: [[0007-persistence-on-vm-core]].
