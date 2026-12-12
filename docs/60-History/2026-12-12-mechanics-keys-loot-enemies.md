---
tags: [history, session]
date: 2026-12-12
commits: cf72223, 7941ed6, 7a37827, 2a7ca2b
---

# 2026-12-12 · Door logic, keys, loot and new enemies

## Request

The user liked the editor but asked for more ways to build mechanics (summarised from Spanish):

- doors that start open, so that for example stepping on a plate closes them;
- doors that need two plates pressed **and** several levers pulled;
- more monsters;
- treasure;
- different key types that open different doors;
- "add variety whenever you can think of it". Edge and Gemini (Plus) could be used for any graphics.

## What was done

- **Rules** (`cf72223`, shared, with 13 new tests in `mechanisms.test.ts`):
  - door conditions can be negated (`!id` = the trigger must be inactive) and combined with `logic: 'ALL' | 'ANY'`. A door's initial state is computed with every trigger inactive, so a door linked to `!plate` starts open and closes when the plate is pressed;
  - manual doors can start open (`isOpen`) and be closed again with F;
  - key doors (`key: RED | BLUE | GREEN | GOLD`) spend one key from the party and then stay unlocked and manual;
  - timers on levers and `HOLD` plates (1–120 s), shown in the snapshot;
  - chests (gold, key, potion; they block their tile and projectiles), loose items (gold, potion, key) picked up by walking on them, gold from killed enemies, all into a **shared party loot**;
  - three enemies: **giant rat** (weak and fast), **ogre** (slow tank that hits hard) and **acolyte** (keeps its distance and casts a ray when it has a clear line of fire);
  - lint for the new fields, including key accounting and reachability of chests and items;
  - protocol v3.
- **Client** (`7941ed6`): 3D chests with an opening lid, floating items, coloured locks on doors and portcullises, the acolyte's green bolt, loot and timers in the HUD, chests, items and locks in the minimap, interaction hints.
- **Editor** (`7a37827`): Elegir, Enemigo, Cofre and Objeto tools, a brush bar, an inspector for every object, link cycling (active → inactive → removed), `Supr` deletes the selection, and canvas badges for timers, `ANY` logic and negated links.
- **Sprites** (`2a7ca2b`): a subagent generated the giant rat, ogre and acolyte strips in Gemini (in Edge, with the skeleton as style reference; 15 images, 12 used) and built the atlases. Three raw strips needed pixel fixes so the figures split correctly. The build script got a `despillEdgesOnly` option, because full despill turned the acolyte's purple robe grey.
- **Pushed and deployed** at the user's request: `57921e1` to the server on vm-core and to Static Web Apps, following [[deployment]]. Checks: `/health` ok with Postgres, the new bundle and the three sheets served, an online game in the test crypt with no console errors. No dungeons were published yet, so no stored map needed the new format.
- **Tested in the browser:** a showcase map with every mechanic (doors that start open, an `ANY` ambush gate, a timed lever, key doors, chests, the three new enemies) lints clean and was played offline: chest opened, keys picked up, rat and acolyte fought, ogre spotted, locks shown.

## Decisions

- [[0008-door-logic-keys-and-party-loot]]: negated conditions instead of a separate "inverted door" flag; keys and gold belong to the party, not to a player; loot lasts one run until progression exists.

## Left pending

- Loot has no use beyond the run yet (phase 5 progression).
- Sprite details: the ogre's attack frames show the club raised rather than mid-swing, and the acolyte's side view is closer to three-quarter. The Gemini chats are in the user's history.
- Balance: the acolyte's ray (about 15 damage every 3.2 s) hurts a lot while you fight something else. Watch it in play.
