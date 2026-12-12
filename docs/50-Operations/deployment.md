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

> [!warning] Pending
> The `azure` repo commit that adds the service (`95d1b62`) is on the local branch `feat/dungeon-crawler` and has not been merged or pushed.

## Update the server

From the game repo, on `main` with everything committed:

```bash
git archive HEAD | ssh david@vm-core 'rm -rf /opt/services/dungeon/src && mkdir -p /opt/services/dungeon/src && tar -x -C /opt/services/dungeon/src'
ssh david@vm-core 'cd /opt/services/dungeon && docker compose up -d --build'
```

- If `docker-compose.yml` changed, copy it over from the `azure` repo first.
- If `ssh vm-core` fails with "Host key verification failed", use the Tailscale IP: `david@100.124.162.77` (see [[known-issues]]).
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
- The server keeps no data: a restart empties the room.

## DNS

In Cloudflare, both records are **DNS only** (grey cloud):

- `A dungeons-ws` → the VM's public IP;
- `CNAME dungeons` → `salmon-coast-02e964b03.6.azurestaticapps.net`.

The `*.daviddiaz.es` wildcard that the `azure` repo mentions did not exist when this was deployed, so `dungeons-ws` got its own record.
