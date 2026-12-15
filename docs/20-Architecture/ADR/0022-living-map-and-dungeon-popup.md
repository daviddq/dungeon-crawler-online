---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0022: A living map, a popup on the dungeon and a motion setting

## Context

With the map as the menu ([[0021-the-map-is-the-menu]]) live, the user found it static. They asked for clouds and some UI animation, for the enter card to appear when clicking a dungeon as a window with a beak pointing at it, and for the clicked dungeon to be centred with an eased animation.

The user's own Windows has "Animation effects" turned off. Browsers report that as `prefers-reduced-motion: reduce`, so respecting it silently would have hidden everything that was asked for.

## Decision

- **The card is a popup anchored to its dungeon.** It opens on click, above the marker if it fits and below if not, and follows the map while it moves. It closes with ✕, Escape or a click on empty map. Until one is open, a hint says "Pulsa una mazmorra para entrar" and the markers pulse.
- **It starts open only when the link brings a destination:** a dungeon, an invite, or the way back from a portal. It also opens when entering fails, to show the reason. A dungeon without a plot gets the same popup, centred and without a beak.
- **Choosing a dungeon flies the camera to it**, easing in and out, without changing the zoom. Dragging or using the wheel cancels the flight.
- **Any point of the world can be centred.** The view used to stop at the edge of the world, so dungeons near the coast could not be centred. Now the rule is that the centre of the screen stays inside the world, and the sea beyond the coast has waves.
- **The ambience is a function of time, without state** (`mapAmbience.ts`), drawn under the markers so names always read.
- **Motion is a setting** in ⚙ ("Animaciones del menú"). It follows the system until the player chooses, and covers the map, the popup and the CSS. The dungeon itself is not affected.

## Consequences

- Entering takes one more click for returning players.
- The map redraws about 30 times per second while visible, and not at all while playing.
- A player whose system asks for less motion sees a still map until they turn it on.
