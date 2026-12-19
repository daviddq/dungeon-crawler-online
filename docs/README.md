---
tags: [index]
---

# Dungeon Crawler Online

Documentation vault for the project. Open this folder (`docs/`) as a vault in Obsidian.

This vault and the code together are the **source of truth** for the project. The code is authoritative for the *how*: constants, signatures and exact formats. The vault is authoritative for the *why*: decisions, design intent and status. When they disagree, the code wins, and the note is fixed in the same commit (see [[conventions]]).

## Start here

- [[vision]]: what the game is and which design rules are non-negotiable
- [[current-state]]: what works today and what does not
- [[roadmap]]: next phases and open tasks
- [[architecture]]: monorepo, packages and data flow
- [[local-development]]: run, test and build

## Structure

| Folder | Contents |
|---|---|
| `00-Inbox` | Quick unsorted notes |
| `10-Vision` | Vision, current state and roadmap |
| `20-Architecture` | Architecture and decisions (ADR) |
| `30-Game` | Game rules as implemented |
| `40-Systems` | One note per technical subsystem |
| `50-Operations` | Procedures: development, deployment, art, conventions |
| `60-History` | Log of work sessions |
| `90-Templates` | Note templates |

## Decisions

| ADR | Decision |
|---|---|
| [[0001-npm-workspaces-monorepo]] | npm workspaces monorepo with strict TypeScript |
| [[0002-shared-simulation]] | The same `DungeonSimulation` on the server and in the browser |
| [[0003-authoritative-ws-server]] | Authoritative server on plain `ws` at 20 Hz, no Colyseus |
| [[0004-procedural-stone]] | Procedural stone with real displacement, no downloaded textures |
| [[0005-painted-sprite-sheets]] | Characters as 4×4 sprite sheets painted with Gemini |
| [[0006-personal-azure-hosting]] | Server on vm-core, client on Static Web Apps |
| [[0007-persistence-on-vm-core]] | PostgreSQL on vm-core, own accounts, all data access through the game server |
| [[0008-door-logic-keys-and-party-loot]] | Negated and ANY door conditions, timers, coloured keys, shared party loot |
| [[0009-torch-light-pool]] | At most 8 torch lights, assigned to the torches nearest the camera |
| [[0010-moving-walls]] | Moving walls as a third door kind, hidden in the minimap and HUD |
| [[0011-procedural-audio]] | All sound synthesised with Web Audio, no sound files |
| [[0012-join-notifications-telegram]] | Telegram notice to the owner when someone joins a room |
| [[0013-chat-speech-bubbles]] | Chat shown as speech bubbles drawn in the scene, client only |
| [[0014-idle-kick]] | The server kicks players who send no commands for 15 minutes |
| [[0015-resume-after-a-drop]] | Dropped players are held for a minute and resumed with a token |
| [[0016-dungeon-moderation]] | Admins listed in `ADMIN_ACCOUNTS` unpublish and restore dungeons |
| [[0017-dungeon-instances-and-party-codes]] | Each dungeon runs as instances: public matchmaking up to 4, private parties by invite code |
| [[0018-world-map-and-plots]] | A 128×128 world generated once and stored; authors place published dungeons on plots |
| [[0019-chunked-instanced-dungeon-geometry]] | Dungeon geometry in instanced 8×8 chunks hidden beyond the fog; dungeons up to 128×128 |
| [[0020-exit-portal-to-the-plot]] | The exit is a floating spiral with a view of the plot's biome (meadow, mine, castle, volcano, beach); clearing returns to the start screen, zoomed onto the dungeon's plot |
| [[0021-the-map-is-the-menu]] | The start screen is the world map with a card to enter; a first visit only asks for name and class |
| [[0022-living-map-and-dungeon-popup]] | The map is animated, the enter card is a popup on the clicked dungeon, the camera flies to it, and motion is a setting |
| [[0023-progression-levels-and-rewards]] | 30 levels on one curve for players and enemies, dungeons with a level, epics for 4, rewards computed by the server, passive block |
| [[0024-english-everywhere]] | Everything in the repository, the game's texts included, is in English; Spanish only in the chat |

## Game

- [[movement]] · [[combat]] · [[enemies-and-ai]] · [[mechanisms]]
- [[map-format]] · [[test-crypt]] · [[controls-and-hud]] · [[dungeon-editor]] · [[world-map]]

## Systems

- [[simulation]] · [[network-protocol]] · [[server]] · [[client]]
- [[scene-rendering]] · [[sprites]] · [[audio]] · [[database]] · [[join-notifications]]

## Operations

- [[local-development]] · [[deployment]] · [[generating-sprites]]
- [[conventions]] · [[known-issues]]

## History

- [[session-log]]

## Key facts

| | |
|---|---|
| Repository | `github.com/daviddq/dungeon-crawler-online` (public), branch `main` |
| Production | https://dungeons.daviddiaz.es · `wss://dungeons-ws.daviddiaz.es` |
| Stack | TypeScript · Three.js · Vite · Tailwind · Node 24 + `ws` · PostgreSQL |
| Server tick | 20 Hz |
| Players per instance | 4 (1 in validation runs). Every playable dungeon runs as public instances and private ones by invite code |
| Persistence | PostgreSQL (PGlite in development). Production still runs phase 2, with no database |
| In-game language | English (see [[0024-english-everywhere]]) |
