---
name: kinetic-type
kind: guide
description: Headlines that move, typing, decoding readouts, a word that changes in place. Read before building one, to place a kinetic type component (kinetic-line, type-writer, decode-text, word-swap) as one element and pick its effect, instead of building it from text layers.
---

These four components carry the craft of moving type: units that move in reading order (a word in Latin, a character in Chinese), entrances on M3 Expressive's springs, holds timed to reading speed, exits faster than entrances, and layouts that never shift while the words arrive. Place each as **one element** and leave its choreography to it; your job is the words, the effect, the timing on the timeline, and the few things it exposes to key.

## Pick the component

| You want                                                  | Component      | Set                                                       |
| --------------------------------------------------------- | -------------- | --------------------------------------------------------- |
| A headline that lands with energy                         | `kinetic-line` | `effect`: `pop` (playful), `slam` (loud, one beat a word) |
| A calm, premium headline                                  | `kinetic-line` | `effect`: `rise`, `blur-in` (soft focus), `flip`          |
| A cinematic title, a name in capitals                     | `kinetic-line` | `effect="tracking"` (letters close in, then drift open)   |
| A search, a prompt, a URL or a command being typed        | `type-writer`  | `look`: `plain`, `field` (search), `terminal`; `exit`     |
| A code, a status, a reveal that resolves out of noise     | `decode-text`  | `glyphs`, `order`, `font`                                 |
| "Make it faster / clearer / yours": one word that changes | `word-swap`    | `lead`, `words`, `trail`, `look="pill"`                   |

Pick one effect per film for headlines and keep it; a film that uses every effect reads as a demo reel. `slam` and `pop` suit short words (one to four); a sentence wants `rise` or `blur-in`.

## Place it

Every one of them covers a 1920 × 1080 frame and draws its own layout inside, so place it at the centre:

```tsx
import KineticLine from '@moga/kinetic-type/kinetic-line.tsx';

<KineticLine id="headline" x={960} y={540} duration={3.2} text="Ship it today" effect="slam" accent="today" />;
```

Type size follows the length of the words unless `size` is set (px at 1080p).

## Time it with the element

- `delay` (default 0.2 s) is when the first unit moves, counted from the element's start.
- With `hold` 0 (the default) it **leaves so that it is gone at the element's end**: make its `duration` reach to where the film moves on, at least about 1 s for the entrance plus the line's reading time (0.6 s plus a second per 3 words or 6 Chinese characters). A `hold` above 0 fixes the seconds it stays settled instead; `exit={0}` (`exit="none"` on `type-writer`) keeps it on to the end.
- `type-writer` types at `cps` characters a second (10–25 reads as a person). Give the element the typing time (characters ÷ cps) plus the reading time. `exit="erase"` deletes it backwards before the next shot.
- `decode-text` resolves over `dur` seconds (default 1.2).
- `word-swap` shows each word for `every` seconds; the element needs `every` × the number of words plus a second.

## Key what it exposes

Key these like any attribute, on a spring:

| Component                                                 | Prop       | What keying it does                                                                 |
| --------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------- |
| `word-swap`                                               | `index`    | 0 → 1 → 2 on the beats of the voice or music: each word lands on its beat           |
| `kinetic-line`                                            | `tracking` | 0 → 0.04 across the hold, on a slow ease: the line opens up                         |
| `kinetic-line`, `type-writer`, `decode-text`, `word-swap` | `focus`    | 1 → 0.3 pushes it back (dimmer, softer, smaller) while something else takes the eye |

```tsx
<WordSwap
  id="claim"
  x={960}
  y={540}
  duration={5}
  lead="Make it"
  words={['faster', 'clearer', 'yours']}
  index={[
    { at: 1.6, value: 0 },
    { at: 2.1, value: 1, spring: '{md.sys.motion.spring.expressive.spatial.default}' },
    { at: 3, value: 1 },
    { at: 3.5, value: 2, spring: '{md.sys.motion.spring.expressive.spatial.default}' },
  ]}
/>
```

## Words

- `accent` (on `kinetic-line`) names the part of the text drawn in the primary colour: the one word that carries the message. One accent per line.
- Write the words as they should read. Spaces are kept exactly as written (the typewriter never adds one), so do not pad words with spaces to time them; time them with `cps` and `every`.

## When the person asks for a change

Change the attributes and keys, not the layout: "more punch" is `effect="slam"` or `pop`; "calmer" is `rise` or `blur-in`; "types too fast" is `cps`; "the word should change on the beat" is keying `index`. Look at the moment again with `look` after each change.
