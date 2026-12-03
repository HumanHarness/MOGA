---
name: kinetic-type
kind: guide
description: Headlines that move, typing, decoding readouts, a word that changes in place, and short-video captions with popping keywords. Read before building one, to place a kinetic type component (kinetic-line, type-writer, decode-text, word-swap, keyword-captions) as one element and pick its effect, instead of building it from text layers.
---

These five components carry the craft of moving type: units that move in reading order (a word in Latin, a character in Chinese), entrances on M3 Expressive's springs, holds timed to reading speed, exits faster than entrances, and layouts that never shift while the words arrive. Place each as **one element** and leave its choreography to it; your job is the words, the effect, the timing on the timeline, and the few things it exposes to key.

## Pick the component

| You want                                                        | Component          | Set                                                       |
| --------------------------------------------------------------- | ------------------ | --------------------------------------------------------- |
| A headline that lands with energy                               | `kinetic-line`     | `effect`: `pop` (playful), `slam` (loud, one beat a word) |
| A calm, premium headline                                        | `kinetic-line`     | `effect`: `rise`, `blur-in` (soft focus), `flip`          |
| A cinematic title, a name in capitals                           | `kinetic-line`     | `effect: tracking` (letters close in, then drift open)    |
| A search, a prompt, a URL or a command being typed              | `type-writer`      | `look`: `plain`, `field` (search), `terminal`; `exit`     |
| A code, a status, a reveal that resolves out of noise           | `decode-text`      | `glyphs`, `order`, `font`                                 |
| "Make it faster / clearer / yours": one word that changes       | `word-swap`        | `lead`, `words`, `trail`, `look: pill`                    |
| Captions for a voice-over or a vertical short, keywords popping | `keyword-captions` | `lines` with `[keywords]`, `cues`, `position`             |

Pick one effect per film for headlines and keep it; a film that uses every effect reads as a demo reel. `slam` and `pop` suit short words (one to four); a sentence wants `rise` or `blur-in`.

## Place it

Every one of them covers the whole frame and draws its own layout inside, so give it the frame as its box:

```json
{
  "id": "headline",
  "type": "component",
  "start": 0,
  "end": 3.2,
  "props": {
    "tag": "kinetic-line",
    "x": 960,
    "y": 540,
    "w": 1920,
    "h": 1080,
    "attrs": { "text": "Ship it today", "effect": "slam", "accent": "today" }
  }
}
```

(For another format, `x`, `y` are the centre and `w`, `h` the frame's size.) Type size follows the length of the words unless `size` is set (px at 1080p).

## Time it with the element

- `start` (default 0.2 s) is when the first unit moves, counted from the element's start.
- With `hold` 0 (the default) it **leaves so that it is gone at the element's end**: set the element's `end` to where the film moves on, at least about 1 s for the entrance plus the line's reading time (0.6 s plus a second per 3 words or 6 Chinese characters). A `hold` above 0 fixes the seconds it stays settled instead; `exit: false` (`exit: "none"` on `type-writer`) keeps it on to the end.
- `type-writer` types at `cps` characters a second (10–25 reads as a person). Give the element the typing time (characters ÷ cps) plus the reading time. `exit: "erase"` deletes it backwards before the next shot.
- `decode-text` resolves over `dur` seconds (default 1.2).
- `word-swap` shows each word for `every` seconds; the element needs `every` × the number of words plus a second.
- `keyword-captions` starts each caption at its cue (`cues`, seconds from the element's start) and pops each word in as it is said at `pace` words a second. Put the voice-over's own timing in `cues`; the last caption runs to the element's end.

## Key what it exposes

Its animatable props are keyframed as `"attr:<prop>"` in `anim`, on a spring token:

| Component                                                 | Prop       | What keying it does                                                                 |
| --------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------- |
| `word-swap`                                               | `index`    | 0 → 1 → 2 on the beats of the voice or music: each word lands on its beat           |
| `keyword-captions`                                        | `lift`     | 0 → 190 while a lower third is on, then back: the captions clear it                 |
| `kinetic-line`                                            | `tracking` | 0 → 0.04 across the hold, on a slow ease: the line opens up                         |
| `kinetic-line`, `type-writer`, `decode-text`, `word-swap` | `focus`    | 1 → 0.3 pushes it back (dimmer, softer, smaller) while something else takes the eye |

```json
"anim": [
  { "prop": "attr:index", "from": 0, "to": 1, "at": 1.6, "dur": 0.5, "ease": "{md.sys.motion.spring.expressive.spatial.default}" },
  { "prop": "attr:index", "to": 2, "at": 3.0, "dur": 0.5, "ease": "{md.sys.motion.spring.expressive.spatial.default}" }
]
```

## Words

- `accent` (on `kinetic-line`) names the part of the text drawn in the primary colour: the one word that carries the message. One accent per line.
- In `keyword-captions`, put one or two keywords per caption in `[brackets]`: `"每个词说到时[弹出]"`. More than two and nothing stands out.
- Write the words as they should read. Spaces are kept exactly as written (the typewriter never adds one), so do not pad words with spaces to time them; time them with `cps`, `cues` and `every`.

## When the person asks for a change

Change the attrs and keys, not the layout: "more punch" is `effect: slam` or `pop`; "calmer" is `rise` or `blur-in`; "types too fast" is `cps`; "the caption is late" is its cue; "the word should change on the beat" is keying `index`. Look at the moment again with `look` after each change.

## Lint

`lint` checks what these draw (safe area, text size, contrast) like any layer. Two review notes are expected and need no fix: `motion/hand-keyed` on the keys above, and `motion/dead-hold` across a component's hold, since lint cannot see the motion inside it.
