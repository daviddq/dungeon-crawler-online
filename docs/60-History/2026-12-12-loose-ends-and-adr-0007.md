---
tags: [history, session]
date: 2026-12-12
---

# 2026-12-12 · Loose ends and ADR-0007

## Request

Clear the roadmap's loose ends:

- merge the `azure` branch;
- add `vm-core` to the SSH config;
- ignore `.claude/launch.json`;
- reconnect automatically.

Then close [[0007-persistence-on-vm-core]].

## What was done

- **`azure` repo:** `feat/dungeon-crawler` was fast-forwarded into `main`, and the branch was deleted.
- **SSH:** added a `Host vm-core` block (Tailscale IP, user `david`) to `~/.ssh/config`. Checked with both Git Bash's SSH and Windows OpenSSH, and confirmed the `dungeon` container is healthy.
- **`.gitignore`:** now covers `.claude/launch.json` and `.claude/settings.local.json`.
- **Reconnection:** `OnlineConnection` retries with growing waits after a drop, up to 10 times, and joins again. `Game` handles a second `WELCOME`. Tested by stopping and restarting the local server: the client came back by itself and could move. See [[client]].
- **ADR-0007 accepted.** The user chose:
  - PostgreSQL, after comparing it with SQLite;
  - their own username and password accounts;
  - all access through the game server;
  - deleting `supabase/` when the new persistence lands.

## Decisions

- [[0007-persistence-on-vm-core]]

## Left pending

- Push the `azure` repo's `main`. The merge is local only.
- Phase 3 starts with deploying `services/postgres` on vm-core (see [[roadmap]]).
