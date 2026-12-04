---
name: callouts
kind: guide
description: Chapters, emphasis and diagrams for tutorials and explainers. Read before adding a section break, marking words that matter, pointing at something with an arrow, showing the steps of a process or what connects to one thing; place a callout component (chapter-card, marker-text, arrow-note, step-flow, hub-spokes) instead of drawing these from shapes.
---

These five components carry the moments an explainer is built from: where a new part starts, which words matter, what to look at, the order things happen in, and what connects to what. Each draws in the scheme's roles, builds in the order the eye reads it, holds with a slow push and leaves together. Your job is the words and the timing against the voice.

## Pick the component

| You want                                          | Component      | Set                                                                       |
| ------------------------------------------------- | -------------- | ------------------------------------------------------------------------- |
| A section break: "Chapter 2, Render in the cloud" | `chapter-card` | `number`, `title`, `kicker`; `align: center` for a calmer break           |
| The key words of a line marked by hand            | `marker-text`  | `text`, `marks` (in order), `style`: highlight, underline, circle, strike |
| An arrow from a note to what it is about          | `arrow-note`   | `text`, target `tx, ty`, note `lx, ly`, `bend`, `look: pill`              |
| A process, step by step                           | `step-flow`    | `steps` ("Write: a sentence, Render, Share"); key `active`                |
| One thing and what connects to it                 | `hub-spokes`   | `center`, `items` (three to eight)                                        |

Pick the mark by what the word does: **highlight** what to remember, **underline** what to stress as it is said, **circle** the one thing to look at, **strike** what is wrong or gone. One style per line, one or two marks per line.

## Place it

- **`chapter-card`, `marker-text`, `arrow-note`, `hub-spokes`** cover the whole frame (960, 540, 1920 × 1080) and keep their content inside the title-safe area.
- **`arrow-note`** takes its points in frame pixels at 1080p. Put it above what it points at and give it `"allow": { "overlap": "<why>" }`. Put the note in empty space and let the arrow cross to the target; a `bend` of ±0.3–0.5 reads as drawn by hand, 0 as a diagram.
- **`step-flow`** takes its own box, about 1600 × 600 at the centre; three to five steps read, a detail after a colon adds a short line under one.

```json
{
  "id": "why",
  "type": "component",
  "props": {
    "tag": "marker-text",
    "x": 960,
    "y": 540,
    "w": 1920,
    "h": 1080,
    "attrs": { "text": "Edit once, ship everywhere", "marks": "once, everywhere", "style": "highlight" }
  }
}
```

## Time it with the voice

- `start` (default 0.2 s) is when it begins, counted from the element's start. With `hold` 0 (the default) each **leaves so that it is gone at the element's end**; `hold` above 0 fixes the seconds settled; `exit: false` keeps it to the end for a cut.
- `marker-text`: the line rises in, the first mark lands 0.55 s after `start`, the next `gap` seconds (0.6) later. Put a mark on the word as it is said: shift `start` so it lands on the beat.
- `step-flow`: the steps arrive together, then light one by one `every` seconds (0.8). To light them on the voice, key `active` instead: 0 for the first step, 1 for the second, on a spring.
- `arrow-note`: the note pops, the arrow draws in under a second and its head lands; give the element 2.5 s or more so the eye can follow it.
- `chapter-card` needs about 3.5 s; a chapter break shorter than that reads as a glitch.

## Key what it exposes

| Component    | Prop       | What keying it does                                                          |
| ------------ | ---------- | ---------------------------------------------------------------------------- |
| `step-flow`  | `active`   | 0 → 1 → 2 on the voice's beats: each step lights when it is named            |
| `arrow-note` | `tx`, `ty` | moves the target: the arrow re-aims (the note stays)                         |
| all five     | `focus`    | 1 → 0.3 pushes it back (dimmer, softer, smaller) while something else speaks |

```json
"anim": [
  { "prop": "attr:active", "from": 0, "to": 1, "at": 1.8, "dur": 0.5, "ease": "{md.sys.motion.spring.expressive.spatial.default}" },
  { "prop": "attr:active", "to": 2, "at": 3.2, "dur": 0.5, "ease": "{md.sys.motion.spring.expressive.spatial.default}" }
]
```

## When the person asks for a change

Change the attrs and keys, not the layout: "make the point clearer" is a mark or an arrow, not more words; "too busy" is fewer marks or items; "the arrow covers it" is a bigger `bend` or the note moved; "the step lit too early" is `every` or keying `active`. Look at the moment again with `look` after each change.

## Lint

`lint` checks what these draw (safe area, text size, contrast) like any layer. Two review notes are expected and need no fix: `motion/hand-keyed` on the keys above, and `motion/dead-hold` across a component's hold, since lint cannot see the motion inside it.
