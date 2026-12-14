---
tags: [history, session]
date: 2026-12-14
commits: [a95086b]
---

# 2026-12-14 · Sound

## Request

"Faltan todos los sonidos del juego". The game had never had sound.

## What was done

- `Sfx` (`client/src/audio/Sfx.ts`): every sound synthesised with Web Audio, with distance attenuation and stereo panning. Ambience: low drone, draught, water drips and torch crackle.
- `Game` maps every `GameEvent` to a sound (combat, spells, healing, enemy wind-ups per type, loot, levers, plates, doors, portcullises, moving walls, deaths, victory) and plays footsteps for every entity that moves one tile.
- `M` mutes and unmutes, saved locally; the controls line in the log mentions it.
- Checked in the browser that the audio starts on the first key press, that actions create their sounds, that `M` works, and that there are no console errors. How the sounds actually sound has not been checked: that needs a listen.

## Decisions

- [[0011-procedural-audio]]: synthesised sound, no files.

## Left pending

- Listening and tuning the sounds.
- No occlusion by walls and no volume slider.
- Deployed on 2026-12-14 at `f972deb`, together with join notifications.
