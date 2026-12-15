---
tags: [operations, deployment]
updated: 2026-12-15
---

# Deployment

Production runs on the user's personal Azure infrastructure. See [[0006-personal-azure-hosting]].

| Part | Where | URL |
|---|---|---|
| Client | Static Web Apps Free `swa-dungeons` (`rg-web-weu`) | https://dungeons.daviddiaz.es |
| Server | `dungeon` container on `vm-core`, behind Traefik | `wss://dungeons-ws.daviddiaz.es` (health at `/health`) |
| Database | Shared `postgres` container on `vm-core`, database and role `dungeon`, network `postgres-net` | internal only |

The **canonical runbook** is in the `azure` repo: `~/workspace/azure/docs/20-Services/dungeon.md`. The compose file is `services/dungeon/docker-compose.yml` and the SWA parameters are in `infra/static/dungeons.bicepparam`. Follow that repo's conventions (`lib.sh` pins the subscription).

The `azure` repo commits that add the service (`95d1b62`) and the shared Postgres (`5f06503`, `6dd1893`) are on its `main`.

The database is documented in the `azure` repo: `docs/20-Services/postgres.md`. That covers deployment, `add-database.sh`, the daily dumps in `/opt/backups/postgres` and the restore steps. On the VM, `DATABASE_URL` lives in `/opt/services/dungeon/.env`. It was written by `add-database.sh` and never leaves the VM.

## Join notifications (Telegram)

The server can send the owner a Telegram message when someone joins a room (see [[join-notifications]]). It is optional: without the variables, the server runs as before.

**1. Secrets on the VM.** Add the values to `/opt/services/dungeon/.env` on vm-core, for example with `ssh david@vm-core` and an editor. They never go into git or into the compose file:

```
TELEGRAM_BOT_TOKEN=<token from BotFather>
TELEGRAM_CHAT_ID=<your chat id>
NOTIFY_IGNORE_ACCOUNTS=<your username in the game>
```

**2. Pass them to the container.** The compose file lists its environment one variable at a time, so the `.env` alone is not enough. In the `azure` repo, add these lines under `environment:` in `services/dungeon/docker-compose.yml`, then copy the file to the VM:

```yaml
      # Join notifications (optional; empty = off). Values only in .env on the VM.
      TELEGRAM_BOT_TOKEN: "${TELEGRAM_BOT_TOKEN:-}"
      TELEGRAM_CHAT_ID: "${TELEGRAM_CHAT_ID:-}"
      NOTIFY_IGNORE_ACCOUNTS: "${NOTIFY_IGNORE_ACCOUNTS:-}"
      CLIENT_URL: "https://dungeons.${DOMAIN}"
```

Done on 2026-12-14 (`azure` commit `58bb25e`); the three values are in the VM `.env`, with a copy of the previous file in `.env.bak-20261214`.

**3. Check.** After `docker compose up -d --build`, `docker logs dungeon` shows `[notify] Avisos de entrada por Telegram activos (ignorando: …)`. Join as a guest from another browser, and the message should arrive about 20 s later.

## Moderators and reconnection

Since 2026-12-15 the server reads two more variables. Both are optional:

- `ADMIN_ACCOUNTS`: game usernames that may unpublish and restore dungeons (see [[0016-dungeon-moderation]]). Empty means nobody can moderate.
- `RECONNECT_GRACE_SECONDS`: how long a dropped player is held (60 by default, see [[0015-resume-after-a-drop]]).

**Set in production on 2026-12-15:** `ADMIN_ACCOUNTS=daviddq` in `/opt/services/dungeon/.env` on vm-core (previous file kept as `.env.bak-20261215`), and `ADMIN_ACCOUNTS: "${ADMIN_ACCOUNTS:-}"` under `environment:` in the `azure` repo's `services/dungeon/docker-compose.yml` (`azure` commit `ac0b53d`). The server logs `[server] Administradores: …` at startup. `RECONNECT_GRACE_SECONDS` is not set, so it uses the default.

The server also applies **migration 2** (`dungeon_moderation`) on its first start after this change: two nullable columns, no data changes.

## Update the server

From the game repo, on `main` with everything committed:

```bash
git -c core.autocrlf=false archive HEAD | ssh david@vm-core 'rm -rf /opt/services/dungeon/src && mkdir -p /opt/services/dungeon/src && tar -x -C /opt/services/dungeon/src'
ssh david@vm-core 'cd /opt/services/dungeon && docker compose up -d --build'
```

- **Keep `-c core.autocrlf=false`.** With `core.autocrlf=true`, Windows' default, `git archive` writes CRLF files.
- If `docker-compose.yml` changed, copy it over from the `azure` repo first.
- `vm-core` is an alias in `~/.ssh/config` (HostName `100.124.162.77`, user `david`), reached through Tailscale. On a new machine, add it before running the runbook (see [[known-issues]]).
- If the server code did not change, the image comes out identical and the container does not restart.

## Update the client

In the game repo:

```bash
npm run build -w @dungeon/shared
VITE_GAME_MODE=online VITE_SERVER_URL=wss://dungeons-ws.daviddiaz.es npm run build -w @dungeon/client
```

Then, in the `azure` repo:

```bash
./infra/scripts/deploy-static.sh dungeons ~/workspace/dungeon-crawler-online/packages/client/dist
```

## Checks after deploying

- `https://dungeons-ws.daviddiaz.es/health` returns `ok: true` and `"database":"postgres"`.
- The server log shows `[db] Migraciones aplicadas: N` only when there are new migrations.
- The site serves the new bundle (`assets/index-<hash>.js`) and the sprite sheets return 200.
- Ideally, play a real game: open the site and enter the dungeon in two tabs.
- If notifications are configured, the log shows `[notify] … activos`, and a guest join sends the Telegram message.

## Rules

- **When `PROTOCOL_VERSION` changes, deploy server and client together** (see [[network-protocol]]).
- **Ask the user before pushing or deploying.** The repo is public.
- Game rooms live in memory, so a restart empties them. Accounts and dungeons live in Postgres and survive.
- `editor.html` is a real file in the build, so Static Web Apps serves it without any routing change.

## DNS

In Cloudflare, both records are **DNS only** (grey cloud):

- `A dungeons-ws` → the VM's public IP;
- `CNAME dungeons` → `salmon-coast-02e964b03.6.azurestaticapps.net`.

The `*.daviddiaz.es` wildcard that the `azure` repo mentions did not exist when this was deployed, so `dungeons-ws` got its own record.
