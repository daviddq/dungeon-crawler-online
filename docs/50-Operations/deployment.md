---
tags: [operations, deployment]
updated: 2026-12-12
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
