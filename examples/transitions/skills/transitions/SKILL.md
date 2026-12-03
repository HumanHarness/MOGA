---
name: transitions
kind: guide
description: Designed transitions between two shots (panel wipe, shape reveal or iris, tile dissolve, ink, light sweep, whip blur). Read before joining two shots with more than a fade, to place a transition component across the cut as one element and time it, instead of keying shapes by hand.
---

These six components are overlays: each covers the frame on the way in, the shots change underneath while it covers, and it uncovers on the way out. Place one **across the cut** between two shots, on top of everything, and leave its choreography to it; your job is the cut point, the length and the look.

## Pick the transition

| You want                                            | Component       | Set                                                 |
| --------------------------------------------------- | --------------- | --------------------------------------------------- |
| An energetic, graphic change of section             | `wipe-panels`   | `panels` (1–4), `direction`, `angle`                |
| A playful, branded reveal; an iris                  | `shape-reveal`  | `shape`, `hole` (both `circle`: an iris), `x`, `y`  |
| A techy, modular change; a dissolve with character  | `tile-dissolve` | `size`, `x`, `y` (where the ripple starts), `order` |
| A soft, organic change (art, food, a calm story)    | `ink-reveal`    | `drops`, `seed`                                     |
| A premium product film: a shine across the cut      | `light-sweep`   | `angle`, `width`, `flash`                           |
| A fast cut that feels like the camera whipped round | `whip-blur`     | `direction`, `strength`; put it over a `push`       |

Pick one or two for a film and keep them; a different transition at every cut reads as a template. Colours come from the scheme (`palette`: `primary`, `tertiary`, `secondary`, `inverse`, `surface`); pick one the next shot does not open on, so the cover reads as a cover.

## Place it

The cut is where one shot (a nested composition) ends and the next begins. Put the transition on top of both, centred on the cut, about 0.9 s long:

```json
{
  "id": "to-features",
  "type": "component",
  "start": 4.55,
  "end": 5.45,
  "props": { "tag": "shape-reveal", "x": 960, "y": 540, "w": 1920, "h": 1080, "attrs": { "shape": "cookie", "hole": "flower" } },
  "allow": { "overlap": "a transition covers the shots on purpose" }
}
```

with the shots meeting at 5.0 s and no `transition` of their own (a hard cut under the cover). Shorter (0.6 s) is snappier, longer (1.2 s) calmer; `hold` keeps it fully covered a little longer at the middle. `x`, `y` on `shape-reveal` and `tile-dissolve` are where it starts: put them on the thing the viewer is looking at (a button just pressed, a logo).

`whip-blur` and `light-sweep` do not hide the cut with colour: `whip-blur` smears whatever moves under it, so give the next shot a `push` transition of about 0.3 s starting at the cut and centre the whip on that push; `light-sweep` flashes white at the cut (`flash` 1) to hide it.

## Key what it exposes

Every transition takes `progress`: -1 runs it on its own clock. Keyframe `"attr:progress"` from 0 to 1 (covered) and on to 2 (uncovered) to land the cover on a beat of the music, with the cut at the moment it reaches 1:

```json
"anim": [
  { "prop": "attr:progress", "from": 0, "to": 1, "at": 0, "dur": 0.4, "ease": { "curve": "inOutQuart", "dur": 0.4 } },
  { "prop": "attr:progress", "to": 2, "at": 0.5, "dur": 0.4, "ease": { "curve": "outQuart", "dur": 0.4 } }
]
```

## When the person asks for a change

"Faster" is a shorter element; "the cut shows" is a cut not at the middle (move the element) or `flash` too low; "too busy" is fewer `panels`, larger `size` or fewer `drops`; "should come from the button" is `x`, `y`. Look at the stretch again with `look` (`--from`/`--to` around the cut) after each change.

## Lint

The `allow.overlap` above is expected: a transition covers the shots on purpose. `lint` still checks the shots themselves.
