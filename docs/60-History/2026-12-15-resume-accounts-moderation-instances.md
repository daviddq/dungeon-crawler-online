---
tags: [history, session]
date: 2026-12-15
commits: [4d97f81, c9a603e, 9b338c3, 4015743]
---

# 2026-12-15 · Resume after a drop, account management, moderation and instances

## Request

"Siguientes pasos?", then "Haz 2, 3 y 4, por orden. Ve añadiendo tests": reconnection without losing your place, account management plus a moderation tool, and the first step of phase 4 (one instance per party).

## What was done

- **Resume after a drop** (`4d97f81`, [[0015-resume-after-a-drop]]):
  - `WELCOME` carries a `resumeToken`, and the client sends it back as `JOIN.resume`.
  - The room holds a dropped player for `RECONNECT_GRACE_SECONDS` (60), marked `away`; enemies ignore it.
  - Clean closes (1000/1001) still leave at once, and a half-open old socket is replaced with 4002.
  - The party panel shows "📡 sin conexión".
- **Account management** (`c9a603e`):
  - `POST /api/auth/password` closes every session and issues a new one.
  - `DELETE /api/me` asks for the password and cascades.
  - A *Cuenta* panel in the account widget, on the start screen and in the editor.
- **Moderation** (`9b338c3`, [[0016-dungeon-moderation]]):
  - `ADMIN_ACCOUNTS`, and migration 2 (`moderated_at`, `moderation_reason`).
  - Admin routes to list, unpublish (with a reason) and restore.
  - An unpublished dungeon is hidden and cannot be played; its rooms close with 4003.
  - Buttons for admins on the start screen; "retirada" for owners.
- **Instances** (`4015743`, [[0017-dungeon-instances-and-party-codes]]):
  - Public instances fill up to 4, then another opens.
  - `party: "new"` opens a private instance with an invite code. The HUD shows the code, and a click copies the invite link.
  - Private instances send no Telegram notices.
  - The start screen scrolls now, because it no longer fitted in 768 px.
- Tests: 26 → 30 shared, 17 → 32 server, including a new `packages/server/test/rooms.test.ts`. The server test script runs with `--test-force-exit`, so a failing room test cannot hang the run.
- Checked in the browser against local servers: resuming with the same id and facing, the away status, changing the password and deleting an account, unpublishing and restoring a dungeon with a guest inside, and a private party joined by link next to a separate public instance.

## Decisions

- [[0015-resume-after-a-drop]], [[0016-dungeon-moderation]], [[0017-dungeon-instances-and-party-codes]].
- No protocol bump: every new field is optional.

## Left pending

- Nothing for the deployment. After "Sí, haz push" and "Sí, despliega", `3cbc221` was deployed on 2026-12-15, server and client together:
  - migration 2 applied;
  - `ADMIN_ACCOUNTS=daviddq` set on the VM, with the compose change in `azure` commit `ac0b53d`.

  Checked afterwards: `/health` with Postgres, the new client bundle, and a private party over `wss://` returning its code and resume token.
- Password reset for a forgotten password still needs the database by hand (no e-mail on accounts).
- Phase 4 continues with the world map, plots and the camp, which should take over forming parties from the invite code.
