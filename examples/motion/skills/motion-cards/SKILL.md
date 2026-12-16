---
name: motion-cards
kind: guide
description: Titles, name straps, lists, quotes, end cards and subtitles. Read before building one, to place a motion component (title-card, lower-third, list-reveal, quote-card, end-card, subtitle-track) as one element and key what it exposes, instead of building it from text and shape layers.
---

These six components carry the craft of their kind: entrances staggered in reading order, holds timed to reading speed, exits faster than entrances, M3 Expressive's springs and colour roles. Place each as **one element** and leave its choreography to it; your job is the words, the timing on the timeline, and the few things it exposes to key.

## Place it

Every one of them covers the whole frame and draws its own layout inside, so give it the frame as its box:

```json
{
  "id": "title",
  "type": "component",
  "start": 0,
  "end": 4.5,
  "props": {
    "tag": "title-card",
    "x": 960,
    "y": 540,
    "w": 1920,
    "h": 1080,
    "attrs": { "title": "Make it move", "subtitle": "Six components, one element each" }
  }
}
```

(For another format, `x`, `y` are the centre and `w`, `h` the frame's size.) An element with no `start`/`end` lasts as long as the composition that holds it.

## Time it with the element

- `start` (an attr, default 0.2 s) is when its entrance begins, counted from the element's start.
- With `hold` 0 (the default) it **leaves so that it is gone at the element's end**: set the element's `end` to where the film moves on. Give it time to be read: about 2 s for the entrance plus the reading time of its words (0.6 s plus a second per 3 words or 6 Chinese characters); a lower third twice that. A `hold` above 0 fixes the seconds it stays settled instead.
- `exit: false` keeps it on to the element's end (before a hard cut, or under a transition).
- `end-card` never leaves; put it last. `subtitle-track` cuts each line on at its cue (`cues`, seconds from the element's start, one per line) and off at the next.

## Key what it exposes

Its animatable props are keyframed as `"attr:<prop>"` in `anim`, on a spring token:

| Component                                                            | Prop        | What keying it does                                                                                 |
| -------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `list-reveal`                                                        | `active`    | -1 → 0 → 1 → 2 as the voice talks about each item: a pill slides under it, the others step back     |
| `quote-card`                                                         | `highlight` | 0 → 1 lands the accent underline under `mark` on a beat (left at -1 it sweeps once the quote lands) |
| `end-card`                                                           | `press`     | 0 → 1 → 0 over about 0.25 s: the button is tapped (a cursor clicking it)                            |
| `subtitle-track`                                                     | `lift`      | 0 → 190 while a lower third is on, then back: the subtitles clear it                                |
| `title-card`                                                         | `tracking`  | 0 → 0.03 across the hold, on a slow ease: the title spreads open                                    |
| `title-card`, `lower-third`, `list-reveal`, `quote-card`, `end-card` | `focus`     | 1 → 0.3 pushes it back (dimmer, softer, smaller) while something else takes the eye, and back to 1  |

```json
"anim": [
  { "prop": "attr:active", "from": -1, "to": 0, "at": 3.6, "dur": 0.5, "ease": "{md.sys.motion.spring.expressive.spatial.default}" },
  { "prop": "attr:active", "to": 1, "at": 4.5, "dur": 0.5, "ease": "{md.sys.motion.spring.expressive.spatial.default}" }
]
```

Every other attr (`side`, `accent`, `marker`, `align`, `kicker`, `pace`, `size`, `position`) is a choice, set once in `attrs`. `read_item component <tag>` lists them all with their defaults.

## When the person asks for a change

Change the attrs and keys, not the layout: "the strap leaves too early" is the element's `end` or `hold`; "slower list" is `pace`; "put the name on the right" is `side`; "less loud" is `focus` or `accent`. Look at the moment again with `look` after each change.

## Lint

`lint` checks what these draw (safe area, text size, contrast) like any layer. Two review notes are expected and need no fix: `motion/hand-keyed` on the keys above, and `motion/dead-hold` across a component's hold, since lint cannot see the motion inside it (each of them pushes in, or holds still on purpose while it is read).
