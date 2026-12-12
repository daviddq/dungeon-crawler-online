---
tags: [history, session]
date: 2026-12-12
commits: 5f8e9f1
---

# 2026-12-12 · Cleric sprite and production update

## Request

"Some character graphics were left to create. Carry on. When you use Gemini, turn on the 'images' option."

## What was done

- With the "Images" tool on, Gemini produced the cleric's actions strip on the first try.
- **Pink glow:** the cleric's golden glow came out pink. Two causes:
  - a semi-transparent gold over magenta reads as pink, so a `glowTint` option was added to the pipeline;
  - Gemini had painted the glow salmon, so a pure yellow-gold glow was requested.
- Cleric registered and checked in game. Commit `5f8e9f1`, pushed together with `2b33bc7`.
- **"Update the backend and frontend in production":** the user warned that another session had already deployed. The runbook in the `azure` repo was followed:
  - `git archive` to vm-core plus `docker compose up -d --build`: the image came out identical, since the server had not changed;
  - client deployed with `deploy-static.sh`;
  - checked that the new bundle and the 5 sprite sheets are served.
- `ssh vm-core` failed because of the host key, so the Tailscale IP was used.
- At the user's request, the PC was shut down once every session was idle.

## Left pending

- Fix `ssh vm-core` in `~/.ssh/config` (see [[known-issues]]).
