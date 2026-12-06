# Product UI

Eight components that show a product the way launch films do, filed in the library folder `product-ui` with the `product-ui` guide that teaches an agent to frame a screenshot and time the gestures on it. They travel as one bundle, `@moga/product-ui`.

| Tag             | What it draws                                                                                                | Keyable                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `phone-frame`   | a realistic phone: metal band, glass bezel, side buttons, camera island or hole, a screenshot on screen      | `scroll`, `tiltX`, `tiltY`, `glare`               |
| `laptop-frame`  | a laptop whose lid opens, the screenshot on its 16 : 10 screen                                               | `scroll`, `open`, `tiltX`                         |
| `browser-frame` | a browser window in the scheme's surfaces, the address typed in with a person's rhythm                       | `scroll`, `typed`, `tiltX`, `tiltY`               |
| `device-3d`     | a phone or laptop in real 3D (three.js r170, MIT, bundled): studio-lit metal and glass, turning and floating | `turn`, `tilt`, `open`, `float`, `zoom`, `scroll` |
| `cursor-click`  | a pointer (or fingertip) gliding stop to stop on a soft arc, pressing with a ring                            |                                                   |
| `toast-note`    | a notification on a spring: banner, toast or snackbar                                                        |                                                   |
| `callout-note`  | a dot on the target, a line drawing out, a label landing                                                     | `tx`, `ty`, `lx`, `ly`                            |
| `spot-light`    | everything dimmed but one hole that closes in like an iris and hops when keyed                               | `x`, `y`, `w`, `h`, `radius`, `dim`               |

The devices are modelled here from rounded shapes; no maker's model, logo or artwork is used. `media/` holds two screenshots of made-up products (a travel app and a dashboard), designed here for the showcase. `compositions/showcase.json` plays every component at 1080p 60 fps, light and dark.

```
node scripts/official-package.ts product-ui [project…]     # pack out/packages/moga-product-ui-<v>.mogapkg, import it into each project
node scripts/official-package.ts product-ui --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render showcase --project examples/product-ui
node cli/moga.ts ci --project examples/product-ui
```

Each folder keeps its own copy of `ui.ts` (the shared curves, finishes and screen), so it builds alone; keep the copies the same.
