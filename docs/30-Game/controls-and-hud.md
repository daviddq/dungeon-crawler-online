---
tags: [game, ui, controls]
code: packages/client/src/game/controls.ts, Input.ts, hud/Hud.ts, hud/Minimap.ts, index.html
---

# Controls and HUD

## Keyboard

| Key | Action |
|---|---|
| `W` / `↑`, `S` / `↓` | Move forward or back one tile |
| `A` / `←`, `D` / `→` | Turn 90° (default scheme) |
| `Q`, `E` | Strafe (default scheme) |
| `F` or click on the scene | Interact with levers, manual doors, key doors and chests |
| `M` | Mute or unmute the sound ([[audio]]) |
| `1` or `Space`, `2`, `3`, `4` | Skills of your class: attack, answer to a telegraphed blow, ranged, potion (see [[combat]]) |
| `Enter` | Chat. The text also appears as a speech bubble over the speaker in the scene, and over the middle of your own screen when you speak (see [[scene-rendering]]) |

### Key schemes

On 2026-12-11 the user asked to swap the turn and strafe keys and to make it configurable.

| Scheme | Turn | Strafe |
|---|---|---|
| `TURN_AD` "A/D turn" (**default**) | A / D | Q / E |
| `TURN_QE` "Q/E turn" (classic) | Q / E | A / D |

- The ←/→ arrows **always turn**.
- The scheme is chosen in ⚙ on the start screen or with the ⚙ button under the d-pad, and saved in `localStorage` under `dungeon.keyScheme`.
- All the logic is in `controls.ts`: `keysFor`, `movementBindings` and `keyLabel`. The HUD and the start-screen help are generated from it, so changing a key only means editing that file.

### Input

`Input.ts` keeps a **queue of up to 3 commands**, so turns are not lost when a background tab throttles the animation loop. While a key is held it repeats the step every 180 ms and the turn every 140 ms. The server checks the pace again (see [[movement]]).

## Start screen

The design is in [[0021-the-map-is-the-menu]] and [[0022-living-map-and-dungeon-popup]].

- **First visit** (no saved name): a welcome panel with name, class and **Play**, which goes straight into the crypt or the linked dungeon. "I already have an account" opens the sign-in form.
- **Afterwards, the [[world-map]]** fills the screen:

| Where | What |
|---|---|
| Top left | The character. Click to change name and class |
| Top right | **Create** (editor, account, own dungeons and plots; online only) and **⚙** (graphics, menu animations and key scheme) |
| On the clicked dungeon | A popup pointing at it: **Enter**, and "Play with friends" to create a private group or use a code. With an invite link, "Join the party" |
| Bottom left | "View as list" and the zoom buttons |
| Bottom centre | The hint "Click a dungeon to enter" while no popup is open, and the notice when the server does not answer |

The name is the character's, not the account's. Name and class are remembered (`dungeon.playerName`, `dungeon.playerClass`); without a name a random one is suggested. Textures are generated while the menu shows; "Tallando la piedra… n/6" only appears if the player enters before they are ready.

### URL parameters

| Parameter | Effect |
|---|---|
| `?mode=online\|offline` | Forces the mode. There is no control for it on screen |
| `?server=wss://…` | Server URL |
| `?name=Ana` | Name (overrides the remembered one, and skips the welcome) |
| `?class=mage` | Class: `warrior`, `mage`, `ranger` or `cleric` |
| `?quality=low\|high` | Graphics quality |
| `?autostart` | Skips the menu |

## HUD

| Area | Contents |
|---|---|
| Top left | **Minimap** with fog. On maps larger than 24 tiles per side it shows a 24×24 window that follows the player, clamped to the map edges. It reveals a radius of 3 tiles around you and up to 7 tiles in the facing direction. Shows compass, coordinates and the mode badge. Enemies winding up appear in orange. Chests (until opened), loose items and locked doors (in the key's colour) are marked too. A closed moving wall is drawn as a wall |
| Top centre | **Target:** the enemy in front of you, with its health and the "WINDING UP A STRIKE!" warning |
| Top right | **Party:** portraits with health and class. In online mode these are the real teammates. In offline mode there are 3 simulated allies (`MockParty`) that do not exist in the simulation |
| Bottom left | **Log and chat:** messages coloured by tone (`info`, `combat`, `warn`, `success`, `system`, `chat`) |
| Bottom centre | **Clickable d-pad** with each button's key in its corner and the ⚙ scheme button; **4-skill bar** of your class, with painted icons (`public/skills/<id>.webp`; the skill's emoji shows if one is missing), animated cooldowns and a GCD bar |
| Bottom right | **Mechanisms:** plates pressed, doors open (moving walls are not counted), enemies standing, a countdown for each running timer (levers and `HOLD` plates), and the **party loot**: gold and a coloured chip per key. The panel flashes when loot is gained |
| Full screen | Damage vignette (blue when the blow is blocked or blessed), golden glow while blessed, death overlay with respawn countdown, "DUNGEON CLEARED!" with the party's gold |

### Interaction hints

Facing something usable shows a hint such as "[F] Pull lever", "[F] Open door" / "[F] Close door" for manual doors, "[F] Open chest", or "[F] Open with the red key" for a key door ("ruby lock: you need the red key" when the party lacks it). Mechanism doors say they cannot be opened by hand.

In-game texts are in **English** (see [[0024-english-everywhere]]).
