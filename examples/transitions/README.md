# Transitions

Six components that each carry a designed transition between two shots as a single element, filed in the library folder `transitions` with the `transitions` guide that teaches an agent to pick, place and time them. They travel as one bundle, `@moga/transitions`, beside `@moga/motion` and `@moga/kinetic-type`.

Each is an overlay placed across a cut: it covers the frame on the way in, the shots change underneath while it covers (the cut at the middle of the element), and it uncovers on the way out. They add what a group's own `transition` cannot: colour, shape and texture of their own. Each is motion-blurred by its own speed. The pack's guide also covers the slide-show transitions a group can take (slide, cover, uncover, cube, flip, split, clock, wipe, zoom-through), shown in `compositions/slideshow.json`.

| Tag             | What it draws                                                                                     | Keyable    |
| --------------- | ------------------------------------------------------------------------------------------------- | ---------- |
| `wipe-panels`   | bands of the scheme's colours slicing across at a slant, peeling away top first                   | `progress` |
| `shape-reveal`  | an M3 Expressive shape swelling and turning to cover, then a hole in another shape opening (iris) | `progress` |
| `tile-dissolve` | tiles popping up in a ripple from a point, round while small, square when they meet; and back     | `progress` |
| `ink-reveal`    | drops of ink blooming together until the frame is one colour, then eaten away by the new shot     | `progress` |
| `light-sweep`   | a band of light burning across the picture, widest with a white flash at the cut                  | `progress` |
| `whip-blur`     | the smear and light streaks of a whip pan, over a `push` between the shots                        | `progress` |

`progress` -1 runs on the element's clock; keyed 0 → 1 → 2 it covers and uncovers on the beats given. `compositions/showcase.json` joins seven shots with all six.

```
node scripts/official-package.ts transitions [project…]     # pack out/packages/moga-transitions-<v>.mogapkg, import it into each project
node scripts/official-package.ts transitions --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/transitions
node cli/moga.ts ci --project examples/transitions
```

Each folder keeps its own copy of `cover.ts` (the cover/reveal clock, curves, palettes), so it builds alone; keep the copies the same.
