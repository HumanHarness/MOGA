---
name: refine
description: Turn a vague comment ("5 to 10 s, something at 8 s is too fast") into precise feedback on the exact asset, layer and moment, linked to the original.
---

People comment loosely. Make each loose comment point at one thing, so it can be fixed, checked and reused. Do not change the composition.

1. Read the comment: the quoted moment or note, its time span, and what it says is wrong or right.
2. Find what it is about: `layers_at` at the moment it names (or a few moments across the span) lists the nested compositions showing and every element with its asset and box. Pick the element that fits the words (the title, the button, the card); if two fit, look at the frame (`still`) and say which you chose and why.
3. Record the precise version, author "agent", with refines set to the original note or example id:
   - a problem or praise of one element: `mark_example` scope element with element, or scope track when it holds for every appearance of that asset;
   - a request to change something: `add_note` with t, to and element.
     Keep the person's words in the note, then add what you found ("ctaButton, 7.8–8.4 s: the press scales 0.9 → 1.08 → 0.97").
4. If nothing on screen fits the words, say so and ask one question instead of guessing.

Reply with one line per comment: original → asset, layer, seconds, verdict or note id.
