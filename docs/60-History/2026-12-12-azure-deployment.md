---
tags: [history, session]
date: 2026-12-12
commits: 2b33bc7 (+ 95d1b62 in the azure repo)
---

# 2026-12-12 · Publishing the game on Azure

## Request

"How can I publish what we have so it can be played online?"

## What was done

- The first proposal followed company policy (`internalweb`). The user answered that **it is a personal project** and that company resources must not be used. They pointed to their `azure` infrastructure repo and confirmed the exception to the external-hosting rule.
- **Design:** server as a container on vm-core behind Traefik, client on Static Web Apps Free. Supabase was ruled out for the server, because Edge Functions are not suitable for a stateful 20 Hz room. See [[0006-personal-azure-hosting]].
- **In this repo:** `packages/server/Dockerfile`, `.dockerignore` and `public/staticwebapp.config.json` (`2b33bc7`).
- **In the `azure` repo,** on the `feat/dungeon-crawler` branch: `services/dungeon/`, `infra/static/dungeons.bicepparam`, the service note and updated tables (`95d1b62`).
- The user chose the subdomains `dungeons` and `dungeons-ws` and created the DNS records in Cloudflare, *DNS only*.
- **Checks:** `/health` over HTTPS, and a real WebSocket session held open for 90 s with no Traefik timeouts.
- **Long DNS troubleshooting:** the user's PC could not connect because of the negative DNS cache at their ISP, including the IPv6 DNS servers advertised by the router. The server was fine. See [[known-issues]].

## Decisions

- [[0006-personal-azure-hosting]].
- Future persistence also on vm-core: [[0007-persistence-on-vm-core]].

## Left pending

- Merge the `feat/dungeon-crawler` branch of the `azure` repo (see [[roadmap]]).
