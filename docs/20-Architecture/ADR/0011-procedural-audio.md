---
tags: [adr]
status: accepted
date: 2026-12-14
---

# ADR-0011: Procedural audio with Web Audio

## Context

The user reported: "Faltan todos los sonidos del juego". The game had never had sound; "audio" was listed under "Not built yet". Sound files would need sourcing and licences, and the project already generates its stone procedurally ([[0004-procedural-stone]]).

## Decision

- Every sound is synthesised at runtime with the Web Audio API from two primitives: an oscillator with a pitch ramp and an envelope, and a burst of filtered white noise. No audio files, no audio library.
- Sounds hang off the existing `GameEvent`s on the client; footsteps come from snapshot position changes. The rules and the protocol do not change.
- Simple positional audio: distance attenuation and stereo panning relative to where the player faces, with no occlusion.
- One mute toggle (`M`), saved locally.

## Consequences

- No download size and no licences. Sounds are easy to tweak in code, but only by ear: they cannot be checked by tests or screenshots.
- Synthesised sounds are recognisable but simpler than recorded ones; if a sound needs more character, a recorded file can replace a single method of `Sfx` later.
