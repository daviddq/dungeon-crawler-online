---
tags: [operations, troubleshooting]
updated: 2026-12-15
---

# Known issues and pitfalls

## Development

### `@dungeon/shared` fails to resolve after moving the folder
The project was moved from `~/workspace/dungeons/dungeon-crawler-online` to `~/workspace/dungeon-crawler-online`, and the workspace links in `node_modules` kept pointing to the old path. **Fix:** run `npm install`. If it touches `package-lock.json` with no real change, revert that file.

### The preview looks frozen or measures few FPS
A hidden browser tab or pane throttles `requestAnimationFrame` and timers. The HUD looks stale and FPS figures are meaningless. Show the pane, or measure with `render` plus a synchronous `readPixels`. It also caused a real bug: turns got lost with a single-slot input buffer, which is why the input now keeps a queue of 3.

### Server type-check fails with "has no exported member" after changing `shared`
The server type-checks against `packages/shared/dist`. Run `npm run build -w @dungeon/shared` first. At runtime, `tsx` uses the `source` condition and does not have this problem.

### `git archive` from Windows produces CRLF files
With `core.autocrlf=true`, `git archive` converts text files to CRLF. On 2026-12-12 this broke a generated `.env` on the VM, where every value ended in `\r`. Always use `git -c core.autocrlf=false archive` for anything copied to the VM.

### PGlite: "ENOENT mkdir .data/pglite"
Older builds did not create the folder. The server now creates it. In the Docker image, the `node` user cannot write to `/app`, so **production must set `DATABASE_URL`** (see [[deployment]]).

### Keys dispatched from the console do not move the player
Synthetic `KeyboardEvent`s on `window` do not always reach `Input`. To drive the game in tests, use `window.__game` or place the camera directly.

## Graphics

- **Flat objects on the floor hidden by the relief:** the exit rune used to show only over the mortar joints. Fixed with `floorFlat`; any new flat floor object needs it (see [[scene-rendering]]).
- **Distant torch flames are hidden:** flames ignore fog, so they used to show as small dots at the end of long corridors. Since chunk culling ([[0019-chunked-instanced-dungeon-geometry]]) they hide with their chunk beyond about 7.5 tiles of view depth.
- **Diagonal shadow bands** from the displacement under grazing light (see [[0004-procedural-stone]]).
- **Sprite art:**
  - the bottom tip of the mage's staff is cut off by a few pixels in the block frame;
  - the ranger's side view is three-quarter rather than a strict profile;
  - the cleric's glow keeps a faint warm tint in a few rays.

  None of these is noticeable at game size.

## Gemini (sprites)

- It stops generating images after about 25 a day, or in long chats if the "Images" tool is off. See [[generating-sprites]].
- Edge only allows one download per page load.

## Deployment and network

### `ssh vm-core` → "Host key verification failed"
Seen on 2026-12-12 and fixed the same day. `known_hosts` only had the VM's Tailscale IP, while the name `vm-core` resolved through Tailscale and so had no known key. The fix is a `Host vm-core` block in `~/.ssh/config` with `HostName 100.124.162.77` and `User david`. It works from both Git Bash and Windows OpenSSH. On a new machine, add the same block.

### "Could not reach the server." with the server up
Right after DNS records are created, resolvers may cache the "does not exist" answer for up to 30 min (negative TTL). The user's ISP (Digi) also advertises its own **IPv6** DNS servers through RA, so changing the IPv4 DNS on the router is not enough. Options:

- turn on "secure DNS" in the browser (no admin rights needed);
- set the DNS servers on the PC from an **administrator** terminal;
- wait for the cache to expire.

Check public resolution with `1.1.1.1` before suspecting the server.

### Azure cannot validate the SWA domain
The Cloudflare record has to be **DNS only**, not proxied.

## Game

- Validation rooms hold one player. Opening the validation link in two tabs makes the second one fail with "You are already validating this dungeon in another tab."
- If the editor is used while signed out, a saved document's status can be stale (it shows a draft that was meanwhile published). Signing in refreshes it.

- Instances hold 4 players; when one empties, it closes and the next player gets a reset dungeon. Players who join without a party are matched into the fullest public instance with room, with no say in which one.
- A private party exists only while someone (or a held player) is inside: once it empties, its code stops working.
- A dropped player is held for only 60 s, and only by the server process: after a server restart, or a longer drop, reconnecting gives a fresh start (new player id, back to the spawn point, reset dungeon if the room emptied). See [[0015-resume-after-a-drop]].
- A held player stays in its tile while away: it can still block a corridor or keep a plate pressed until it comes back or the minute runs out.
- No persistence: a server restart loses everything.

## Network

- **`STATE` carries every entity:** about 380 bytes each, sent whenever a tick changes something. A 128×128 test map with 98 enemies gives about 37 KB per `STATE`, so a large map with up to 128 enemies fighting can approach 1 MB/s per client at 20 Hz. Sending only the entities near each player, or compressing the socket, would fix it.
