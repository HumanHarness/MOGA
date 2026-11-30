# MOGA judge rubric

The judge is a model that reviews a render before a human does. Input: `out/ci/sheet-light.png`, `out/ci/sheet-dark.png`,
`out/ci/report.json` (lint + visual diffs + open notes) and the storyboard. Output: JSON
`{ "verdict": "pass" | "revise", "scores": {...}, "notes": [{ "t": 4.2, "scene": "team", "layer": "card2", "text": "...", "author": "judge" }] }`.
Notes use the same shape as `doc.notes`, so the agent that fixes them and the human who signs off read one list.

Score each 1–5 and quote the frame time for anything below 4:

1. **Continuity** — every cut is motivated (push, zoom, expand from a card); no unrelated hard cuts, no black frames.
2. **No dead holds** — nothing sits still for more than ~3 s; holds still breathe (idle drift, slow push).
3. **Hierarchy** — one idea per beat, one headline at a time; the eye knows where to go within 0.5 s of a cut.
4. **Motion quality** — springs from the token set; anticipation and overshoot where it helps; nothing linear except progress.
5. **Brand** — real product UI, real avatars and logo; colours and radii only from tokens; light and dark both read.
6. **Claims** — copy matches what the product does (Bots run on the user's own computer; reached from phone, desktop and group chats).
7. **Readability** — every line of copy is on screen long enough and big enough on a phone.

A human signs off last. The judge can only add notes and a verdict; it never edits the document.
