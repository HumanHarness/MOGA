---
name: motion-cards
kind: guide
description: Titles, name straps, lists, quotes, end cards and subtitles. Read before building one, to place a motion component (title-card, lower-third, list-reveal, quote-card, end-card, subtitle-line) as one element and key what it exposes, instead of building it from text and shape layers.
---

These six components carry the craft of their kind: entrances staggered in reading order, holds timed to reading speed, exits faster than entrances, M3 Expressive's springs and colour roles. Place each as **one element** and leave its choreography to it; your job is the words, the timing on the timeline, and the few things it exposes to key.

## Place it

Every one of them covers a 1920 × 1080 frame and draws its own layout inside, so place it at the centre:

```tsx
import TitleCard from '@moga/motion/title-card.tsx';

<TitleCard id="title" x={960} y={540} duration={4.5} title="Make it move" subtitle="Six components, one element each" />;
```

An element with no `duration` lasts as long as the composition that holds it.

## Time it with the element

- `delay` (default 0.2 s) is when its entrance begins, counted from the element's start.
- With `hold` 0 (the default) it **leaves so that it is gone at the element's end**: make its `duration` reach to where the film moves on. Give it time to be read: about 2 s for the entrance plus the reading time of its words (0.6 s plus a second per 3 words or 6 Chinese characters); a lower third twice that. A `hold` above 0 fixes the seconds it stays settled instead.
- `exit={0}` keeps it on to the element's end (before a hard cut, or under a transition).
- `end-card` never leaves; put it last. `subtitle-line` is one line of subtitles: place one per line, each with the `start` and `duration` it is said for.

## Key what it exposes

Key these like any attribute, on a spring:

| Component                                                            | Prop        | What keying it does                                                                                 |
| -------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `list-reveal`                                                        | `active`    | -1 → 0 → 1 → 2 as the voice talks about each item: a pill slides under it, the others step back     |
| `quote-card`                                                         | `highlight` | 0 → 1 lands the accent underline under `mark` on a beat (left at -1 it sweeps once the quote lands) |
| `end-card`                                                           | `press`     | 0 → 1 → 0 over about 0.25 s: the button is tapped (a cursor clicking it)                            |
| `subtitle-line`                                                      | `lift`      | 0 → 190 while a lower third is on, then back: the subtitles clear it                                |
| `title-card`                                                         | `tracking`  | 0 → 0.03 across the hold, on a slow ease: the title spreads open                                    |
| `title-card`, `lower-third`, `list-reveal`, `quote-card`, `end-card` | `focus`     | 1 → 0.3 pushes it back (dimmer, softer, smaller) while something else takes the eye, and back to 1  |

```tsx
<ListReveal
  id="list"
  x={960}
  y={540}
  duration={7}
  items={['Place one element', 'Key what it exposes']}
  active={[
    { at: 3.6, value: -1 },
    { at: 4.1, value: 0, spring: '{md.sys.motion.spring.expressive.spatial.default}' },
    { at: 4.5, value: 0 },
    { at: 5, value: 1, spring: '{md.sys.motion.spring.expressive.spatial.default}' },
  ]}
/>
```

Every other attribute (`side`, `accent`, `marker`, `kicker`, `pace`, `size`, `edge`) is a choice, set once. `element_params` lists them all with their defaults.

## When the person asks for a change

Change the attributes and keys, not the layout: "the strap leaves too early" is the element's `duration` or `hold`; "slower list" is `pace`; "put the name on the right" is `side`; "less loud" is `focus` or `accent`. Look at the moment again with `look` after each change.
