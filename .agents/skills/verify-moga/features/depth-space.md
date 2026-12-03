# Depth space: elements at a z, a camera with a lens, focus pulls, shared nested compositions

## Sub-features

- A camera with a `lens` draws every element in perspective at its `z` (higher is nearer), nearer over farther whatever the element order.
- `aperture` blurs as a lens does, away from `focus`; `focus: "@<element>"` follows that element; `pull_focus` keys a pull.
- The camera's `z` pushes in (lower) and pulls back, with parallax; an element passing the camera fades out.
- `"space": "shared"` on a nested composition puts its elements into the outer composition's space.
- Lint: `depth/focus-unknown`, `depth/shared-look`; render lint skips out-of-focus elements and elements at clearly different depths.
- A camera without a lens paints exactly as before.

## How to get to it (user POV)

Ask the agent for a shot that flies through depth, or run `set_depth` and `pull_focus` from the CLI; play it in the Studio preview, which is the stage that renders.

## Driving it with verify-moga

1. `node cli/moga.ts lint depth --project examples/depth` (data and render rules; only `review` findings expected).
2. `node cli/moga.ts still depth --t 0.5 --project examples/depth` and at 3.5, 6, 8, 9.6, 11.9: the title sharp, then the far card in focus, the title rushing past soft, the card passing between the stat cards, the caption in focus.
3. On a copy: `set-depth --composition depth --camera '{"lens":1000}' --share shot1`, `pull-focus --composition depth --to reach --at 5`, then `get-composition` shows `camera.anim` with `"to": "@reach"`.
4. `node --test test/depth.test.ts test/depth-render.test.ts`.

## Gotchas

- `z` in a depth space is px (hundreds to thousands); in a flat composition it is a small stacking number. A document only becomes a depth space when its camera gets a lens.
- A shared nested composition's own camera, ground, transition and adjustment elements are not drawn.
- An adjustment element still grades what is before it in element order, not by depth.
