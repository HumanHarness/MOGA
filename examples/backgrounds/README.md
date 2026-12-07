# Backgrounds

Five components for the ground a shot stands on and the texture over it, filed in the library folder `backgrounds` with the `backgrounds` guide that teaches an agent to pick, place and time them. They travel as one bundle, `@moga/backgrounds`.

| Tag             | What it draws                                                                                 | Keyable                 |
| --------------- | --------------------------------------------------------------------------------------------- | ----------------------- |
| `mesh-gradient` | a soft field of colour: four pools of the scheme's colours drifting on their own orbits       | `energy`                |
| `dot-field`     | a grid of dots that breathes as a wave runs through it (ripple, diagonal or clouds)           | `clear` (`pulse` beats) |
| `light-sweep`   | soft beams of light lying across the surface, and a bright band that crosses once             | `glow` (`sweep` beats)  |
| `halftone-dots` | a slanted screen of ink dots whose sizes follow a moving tone, like print                     | `level`, `clear`        |
| `film-grain`    | grain that boils at 24 frames a second, a vignette and a faint flicker, over everything below | `amount`, `vignette`    |

Each draws one WebGL fragment shader over its box. Every pixel is a function of time, the props and the scheme's colours (noise from a hash, never a random source), so a frame renders the same every time and in any order. `compositions/showcase.json` plays every component, light and dark.

```
node scripts/official-package.ts backgrounds [project…]   # pack out/packages/moga-backgrounds-<v>.mogapkg, import it into each project
node scripts/official-package.ts backgrounds --publish    # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/backgrounds
node cli/moga.ts ci --project examples/backgrounds
```

Each folder keeps its own copy of `bg.ts` (the shader runner, the shared noise and the colour helpers), so it builds alone; keep the copies the same.
