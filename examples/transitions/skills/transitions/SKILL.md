---
name: transitions
kind: guide
description: Designed transitions between two shots (panel wipe, shape reveal or iris, tile dissolve, ink, light sweep, whip blur). Read before joining two shots with more than a fade, to place a transition component across the cut as one element and time it, instead of keying shapes by hand.
---

The six components here are overlays: colour, shape or light that covers the cut between two shots. To move the shots themselves, see the end. Make the film 60 fps (`fps={60}`) when it leans on transitions: at 30 fps a fast cover steps instead of gliding.

These six components are overlays: each covers the frame on the way in, the shots change underneath while it covers, and it uncovers on the way out. Place one **across the cut** between two shots, on top of everything, and leave its choreography to it; your job is the cut point, the length and the look.

## Pick the transition

| You want                                            | Component       | Set                                                               |
| --------------------------------------------------- | --------------- | ----------------------------------------------------------------- |
| An energetic, graphic change of section             | `wipe-panels`   | `panels` (1–4), `direction`, `angle`                              |
| A playful, branded reveal; an iris                  | `shape-reveal`  | `shape`, `hole` (both `circle`: an iris), `fromX`, `fromY`        |
| A techy, modular change; a dissolve with character  | `tile-dissolve` | `size`, `fromX`, `fromY` (where the ripple starts), `order`       |
| A soft, organic change (art, food, a calm story)    | `ink-reveal`    | `drops`, `seed`                                                   |
| A premium product film: a shine across the cut      | `light-sweep`   | `angle`, `width`, `flash`                                         |
| A fast cut that feels like the camera whipped round | `whip-blur`     | `direction`, `strength`; put it over shots that move the same way |

Every overlay eases into the cut and out of it on the same curve, so the cover never jolts at the middle.

Pick one or two for a film and keep them; a different transition at every cut reads as a template. Colours come from the scheme (`palette`: `primary`, `tertiary`, `secondary`, `inverse`, `surface`); pick one the next shot does not open on, so the cover reads as a cover.

## Place it

The cut is where one shot (a nested composition) ends and the next begins. Put the transition on top of both, centred on the cut, about 1.2 s long:

```tsx
import ShapeReveal from '@moga/transitions/shape-reveal.tsx';

<ShapeReveal id="to-features" x={960} y={540} start={4.4} duration={1.2} shape="cookie" hole="flower" />;
```

with the shots meeting at 5.0 s (a hard cut under the cover). Shorter (0.8 s) is snappier, longer (1.6 s) calmer; `hold` keeps it fully covered a little longer at the middle. `fromX`, `fromY` on `shape-reveal` and `tile-dissolve` are where it starts, 0 to 1 across the frame: put them on the thing the viewer is looking at (a button just pressed, a logo).

`whip-blur` and `light-sweep` do not hide the cut with colour: `whip-blur` smears whatever moves under it, so slide the next shot in over about 0.3 s from the cut and centre the whip on that move; `light-sweep` flashes white at the cut (`flash` 1) to hide it.

## Key what it exposes

Every transition takes `progress`: -1 runs it on its own clock. Key it from 0 to 1 (covered) and on to 2 (uncovered) to land the cover on a beat of the music, with the cut at the moment it reaches 1:

```tsx
<ShapeReveal
  id="to-features"
  x={960}
  y={540}
  start={4.6}
  duration={0.9}
  progress={[
    { at: 0, value: 0 },
    { at: 0.4, value: 1, ease: 'inOut(4)' },
    { at: 0.5, value: 1 },
    { at: 0.9, value: 2, ease: 'out(4)' },
  ]}
/>
```

## When the person asks for a change

"Faster" is a shorter element; "the cut shows" is a cut not at the middle (move the element) or `flash` too low; "too busy" is fewer `panels`, larger `size` or fewer `drops`; "should come from the button" is `fromX`, `fromY`. Look at the stretch around the cut again after each change.

## Move the shots themselves

When the shots should move rather than be covered, key the two shots over the same 0.6 to 0.8 s:

| You want                                | Key                                                                                                                         |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Both shots travel left together         | `x` of the last from the centre to one frame's width left of it, `x` of the next from one frame's width right to the centre |
| The next slides in over the last        | `x` of the next alone, with the next on top                                                                                 |
| The last slides away, the next is under | `x` of the last alone, with the last on top                                                                                 |
| The shot turns over like a card         | `rotateY` of each shot under a `<Camera>` with a `lens`                                                                     |

Start a shot's own entrances once the move has landed.
