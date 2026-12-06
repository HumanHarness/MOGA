# Launch

Five components for the beats of a launch film, filed in the library folder `launch` with the `launch` guide that teaches an agent to pick, order and time them. They travel as one bundle, `@moga/launch`.

| Tag              | What it draws                                                                                         | Keyable |
| ---------------- | ----------------------------------------------------------------------------------------------------- | ------- |
| `countdown-flip` | 3, 2, 1 on a split-flap card, a ring draining each second, the word popping out on zero               | `focus` |
| `logo-draw`      | a mark's outline traced by a pen, flooded with colour, the name rising beside it (any SVG path)       | `focus` |
| `claim-slam`     | a claim hit out one phrase at a time, filling the frame, the ground flipping to the primary colour    | none    |
| `name-reveal`    | a name landing like an airport board, each letter's reel stopping left to right, a rule and a tagline | `focus` |
| `url-reveal`     | an address bar growing from a dot, the address typing in, a pointer clicking it, a kicker above       | `focus` |

Colours are the scheme's roles, so light, dark and the project's seed all work; reels and flaps are the same every render. `compositions/showcase.json` plays every component, light and dark.

```
node scripts/official-package.ts launch [project…]     # pack out/packages/moga-launch-<v>.mogapkg, import it into each project
node scripts/official-package.ts launch --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/launch
node cli/moga.ts ci --project examples/launch
```

Each folder keeps its own copy of `launch.ts` (the shared curves, sizes and helpers), so it builds alone; keep the copies the same.
