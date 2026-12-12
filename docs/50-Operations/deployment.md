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

The **canonical runbook** is in the `azure` repo: `~/workspace/azure/docs/20-Services/dungeon.md`. The compose file is `services/dungeon/docker-compose.yml` and the SWA parameters are in `infra/static/dungeons.bicepparam`. Follow that repo's conventions (`lib.sh` pins the subscription).

The `azure` repo commit that adds the service (`95d1b62`) was merged into `main` on 2026-12-12.

> [!warning] Phase 3 is not in production yet
> Production runs the phase 2 server (`5f8e9f1`) and the phase 2 client, plus nothing of the 2026-12-12 work. **Do not redeploy only one half.**
>
> - The new server requires `DATABASE_URL`: without it the container fails at startup.
> - The new client speaks protocol v2, which the old server rejects.

## First deployment of phase 3

All of this is done in the `azure` repo, following its conventions, and has to be approved by the user first:

1. **Postgres on vm-core.**
   - Bring up the prepared `services/postgres` container.
   - Create the `dungeon` database and a `dungeon` role that owns it.
   - Set up the daily encrypted `pg_dump` to Blob and test a restore (`azure` runbooks).
2. **Game container.**
   - Add `DATABASE_URL=postgres://dungeon:<password>@<postgres host>:5432/dungeon` and `CORS_ORIGINS=https://dungeons.daviddiaz.es` to `/opt/services/dungeon/.env` on the VM. Never commit it.
   - Put the container on the same Docker network as Postgres (`services/dungeon/docker-compose.yml`).
   - Write the variables into `services/dungeon/.env.example`.
3. **Server, then client right after,** with the procedures below. The server creates the tables at startup: look for `[db] Migraciones aplicadas: 1` in the logs.
4. **Check:**
   - `/health` returns `"database":"postgres"`;
   - `https://dungeons.daviddiaz.es/editor.html` loads;
   - create an account, save a dungeon, validate it, and see it in the menu from another browser.

## Update the server

From the game repo, on `main` with everything committed:

```bash
git archive HEAD | ssh david@vm-core 'rm -rf /opt/services/dungeon/src && mkdir -p /opt/services/dungeon/src && tar -x -C /opt/services/dungeon/src'
ssh david@vm-core 'cd /opt/services/dungeon && docker compose up -d --build'
```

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

- `https://dungeons-ws.daviddiaz.es/health` returns `ok: true`.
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
