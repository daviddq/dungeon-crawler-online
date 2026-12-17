---
tags: [system]
code: packages/client/src/audio/Sfx.ts, packages/client/src/game/Game.ts
---

# Audio

All game sound is synthesised in the browser with the Web Audio API: filtered noise and oscillators with short envelopes. There are no sound files ([[0011-procedural-audio]]). It lives in `Sfx` (`client/src/audio/Sfx.ts`), and `Game` decides what plays.

## Structure

| File | Contents |
|---|---|
| `audio/Sfx.ts` | Audio context, primitives (`tone`, `noise`), ambience and one method per sound |
| `game/Game.ts` | `eventSound(ev)` maps each `GameEvent` to a sound; `stepSounds(snapshot)` plays footsteps from position changes |
| `game/Input.ts` | `M` toggles sound |

## How it works

- **Start:** browsers only allow audio after a user gesture, so the `AudioContext` is created on the first key press or click. The ambience starts then.
- **Position:** a sound with a position is attenuated with distance (`1 / (1 + 0.3·d²)`, silent beyond 11 tiles) and panned left or right according to where the player faces. Sounds of the player's own actions have no position. Walls do not muffle anything.
- **Ambience:** a low drone (two detuned 55 Hz sines and one at 110 Hz), a draught of filtered noise that rises and falls, random water drips around the player, and crackling from the nearest torch within 4 tiles.
- **Footsteps** come from the snapshot, not from events: an entity that moved exactly one tile steps. Your own steps are centred; others are placed where they are. Rats scurry, ogres thud, skeletons clack.

| Event | Sound |
|---|---|
| `DAMAGE` | Thud (melee), zap (spell), metallic clang when blocked, plus a "shing" for spikes |
| `SKILL_USED` | By kind: swing (`MELEE`), rising spell or weapon whoosh (`RAY`: the axe and the arrow), rush (`CHARGE`, `RETREAT`), whistle (`BLINK`), chord (`WARD`) |
| `INTERRUPT` | Soft metallic clang |
| `HEAL` | Bubbles and a chime |
| `WINDUP` | Per enemy: rattle (skeleton), squeak (rat), growl (ogre), chant (acolyte) |
| `MISS` (enemies) | Swing |
| `PROJECTILE` | Acolyte's dark bolt |
| `LOOT` | Chest creak, coins, key jingle, bottle clink |
| `UNLOCK` | Lock click |
| `DEATH` / `RESPAWN` | Falling tone and crumble / short arpeggio |
| `TRIGGER` | Lever clunk or plate click |
| `DOOR` | Hinge creak or slam (door), chain rattle or iron clang (portcullis), 2.6 s stone grinding (moving wall) |
| `BUMP` (own) | Dull thud |
| `CLEARED` (own) | Short fanfare |

## Configuration

- `M` mutes and unmutes; the choice is saved in `localStorage` (`dungeon.muted`).
- Master volume 0.8, ambience bus 0.05. Each sound sets its own gains in `Sfx.ts`.

## Known limitations

- No volume slider, only mute.
- No occlusion: a sound behind a wall is as loud as one in a corridor at the same distance.
- Not tested on mobile browsers.
