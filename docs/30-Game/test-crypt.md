---
tags: [game, map]
code: packages/shared/src/maps/test-dungeon.json
---

# Test crypt ("Cripta de Pruebas")

The 12×12 prototype map, and the one played in production. It meets the initial brief: narrow corridors, torches, 1 lever, 2 plates that open a portcullis, and 1 enemy.

```
   x 0123456789AB
y 0  ############      torches at (1,0) (5,0) (10,0) (7,6) (0,7) (0,9) (11,10)
  1  #@.#.......#      @ spawn (1,1) facing S
  2  L..#.#O#.#.#      L lever1 in the wall at (0,2), face E   · O pit
  3  #..D.......#      D door1 (3,3), lockedBy lever1
  4  ####.#.#.#.#
  5  #....#.S.#.#      S skeleton (7,5) facing W
  6  #.####.###.#
  7  #...^..#P..#      ^ spikes (4,7) · P plate2 (8,7) LATCH
  8  ######.#####
  9  #....#.G...#      G gate1 (7,9) PORTCULLIS, lockedBy plate1 + plate2
 10  #P##...#..X#      P plate1 (1,10) LATCH · X exit (10,10)
 11  ############
```

## Walkthrough

1. In the starting room, turn west and pull the **lever**: the door to the east opens.
2. The **skeleton** guards the middle area. When it raises its weapon you have about 0.9 s to leave the tile or use your key `2` skill.
3. Step on **both plates**: the one in the southwest corner and the one at the end of the eastern dead end. They are `LATCH`, so they stay pressed.
4. Go through the **portcullis** and step on the **exit rune**.

In earlier sessions the final part (plates, portcullis and exit) was tested by placing the player from the console with `window.__game`, which only exists in development builds.
