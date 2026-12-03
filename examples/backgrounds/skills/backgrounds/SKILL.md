---
name: backgrounds
kind: guide
description: Moving grounds and film texture. Read before giving a shot a background that is more than a flat colour, or making footage and titles feel shot on film; place a background component (mesh-gradient, dot-field, light-sweep, halftone-dots, film-grain) instead of animating gradients or noise from shapes.
---

These five components are the ground a shot stands on and the texture over it. Each is drawn by the GPU from time alone, so every render matches, and each takes its colours from the scheme, so light, dark and the project's seed all work. They move slowly on purpose: a background that competes with the words is a mistake. Your job is to pick one per shot, keep the words readable on it, and give it one moment that lands on the beat.

## Pick the component

| You want                                             | Component       | Set                                                                            |
| ---------------------------------------------------- | --------------- | ------------------------------------------------------------------------------ |
| A soft, flowing field of colour under a title        | `mesh-gradient` | `tone: soft` under text; `tone: vivid` for a title alone; `colors` to brand it |
| A grid of dots that breathes, with a pulse on a beat | `dot-field`     | `wave`: ripple, diagonal or clouds; `clear` to keep the middle for a title     |
| Light falling across a wall, a sweep that catches it | `light-sweep`   | `beams`, `angle`; `sweep` beats for a reveal                                   |
| A printed, graphic texture that moves                | `halftone-dots` | `field`: clouds, gradient or ripple; `ink`; `clear` for a title                |
| Footage or titles that feel shot on film             | `film-grain`    | `amount`, `size`, `vignette`; over everything it should touch                  |

One background per shot. `film-grain` is the exception: it goes over another one (or over footage), never alone.

## Place it

- Every background covers the whole frame (960, 540, 1920 × 1080) and runs to its edges: give the layer `"bleed": true`.
- Put the background **first** in the shot's elements, so everything else draws over it. Put `film-grain` **last**, over everything, with `"allow": { "overlap": "grain lies over the whole shot" }`.
- Keep words readable: use `tone: soft` under body text, and `clear` 0.8–1 on `dot-field` and `halftone-dots` when a title sits in the middle. In dark, `mesh-gradient` keeps its pools dim enough for light text by itself.

```json
{
  "id": "ground",
  "type": "component",
  "bleed": true,
  "props": {
    "tag": "mesh-gradient",
    "x": 960,
    "y": 540,
    "w": 1920,
    "h": 1080,
    "attrs": { "tone": "soft", "speed": 1.5 }
  }
}
```

## Time it with the voice

A background has no entrance of its own: it is there when the shot starts. `fade` (seconds) fades it in and out, for a background that spans a cut. What you time is its moments, in two kinds.

**Beats**, written as seconds from the element's start, comma separated. Each runs a one-shot move at its own pace, so put the beat where the voice lands and the move takes care of itself:

| Component     | Prop    | On each beat                                                                                          |
| ------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| `dot-field`   | `pulse` | a bright ring runs out from (`x`, `y`) over 2.2 s                                                     |
| `light-sweep` | `sweep` | a bright band crosses the frame in 1.2 s; bring the title in about 0.3 s after the beat, as it passes |

**Keys**, for a change that holds:

| Component                    | Key                  | What it does                                                                 |
| ---------------------------- | -------------------- | ---------------------------------------------------------------------------- |
| `mesh-gradient`              | `energy`             | 0 → 1: the pools swell and richen under a drop or a reveal                   |
| `halftone-dots`              | `level`              | toward 1 floods it with ink, toward 0 empties it, for a cut to a new section |
| `dot-field`, `halftone-dots` | `clear`              | 0 → 1 opens the middle as a title arrives                                    |
| `light-sweep`                | `glow`               | brighter beams as the shot builds                                            |
| `film-grain`                 | `amount`, `vignette` | heavier for a flashback, lighter as the story returns                        |

Key them on the scheme's springs (`{md.sys.motion.spring.standard.spatial.slow}`; `expressive` for `energy`), and let the words arrive a beat after the moment, not with it.

```json
"attrs": { "sweep": "1.6" },
"anim": [{ "prop": "attr:energy", "from": 0, "to": 1, "at": 2.4, "dur": 1.2, "ease": "{md.sys.motion.spring.expressive.spatial.slow}" }]
```

## Speed

`speed` 1 is a slow drift you feel more than see; 2 reads as alive in a short clip; above 3 it starts to compete with the words. Hold a shot at least 3 s, or the movement never registers.
