---
name: explainer
kind: guide
description: A film that teaches or explains - science, maths, a process, how a product works, data or history. Read before building, for one idea, one example, values computed not guessed, and labels people can read.
---

An explainer works when the viewer could redraw the idea afterwards. It fails by being wrong (a curve drawn by eye, a date from memory) or unreadable (labels that flash by, everything moving at once). 10–15 s holds exactly one idea; 45–90 s holds one question answered in three to six steps.

## 1. Plan the idea

Settle three things first:

- **The one idea**, as a sentence the viewer could say ("a phase is how much of the lit half faces Earth").
- **One persistent example** that carries the whole film (one triangle, one ball, one cup of coffee). Never swap examples halfway.
- **The visible change** that proves it.

Order: set up the objects, show the change, name it (a label or formula), hold the conclusion. Show the motion before the formula, never the formula alone. A longer film opens on the question or a surprising observation within three seconds and ends on the answer in one line; a recap is the pieces assembled in one frame, not a wall of text.

## 2. Compute, do not draw by eye

- Every position, curve and angle comes from the real relation: sample y = sin θ, Snell's law for a ray, the real data for a chart, shared vertices as the same numbers. Work the few numbers out yourself and write them into keyframes; a curve, ray or field that changes every frame is a code layer (`<Html id="scene" src="media/scene.html" w={1920} h={1080} />`, canvas or SVG drawn in `seek(t)` from the formula, so the page does the maths). Do not write and run scripts to calculate: work it out and write the numbers in.
- The persistent example stays on screen and fills the frame through the whole film; nothing leaves before the next step has arrived.
- One scale and one origin per diagram; the picture agrees with the numbers it states.
- Only facts you are sure of, or that the person gave. Leave out a claim you cannot check. Mark schematic sizes "not to scale".

## 3. Identity

- What the viewer follows keeps its identity: the same element moves and changes (its own keyframes or motion), never a fade out and a new copy elsewhere.
- One colour means one quantity for the whole film (a² is always the same token). A palette of the quantities that matter plus neutrals.
- When a shape changes, move it corner to corner so the change can be followed.
- One thing moves at a time at the key moment; everything else stays still.

## 4. Text and pace

- The diagram fills at least 60% of the frame's width or height. Side panels and legends are few, large and grouped.
- Sizes at 1080p: labels ≥ 28 px, captions ≥ 36 px, titles ≥ 64 px. Labels sit beside what they name (never on it) and follow it when it moves; lint catches overlaps and overflow.
- Hold a label letters / 15 + 1.5 s after it has arrived (Chinese: characters / 4.5 + 1.5 s). In a short film that means few words: a few labels and one closing line.
- Formulas: a math font or an SVG of the typeset formula; check minus signs, sub- and superscripts at size.
- A short hold to set up, an even main action, a longer hold on the conclusion. Do not stop the motion for every label. Give the hard step more time and the easy ones less.

## 5. Looks that suit explainers

- Dark maths: near-black blue background, thin light strokes, three or four saturated accents, smooth eases.
- Clean diagram: white or paper ground, dark lines, one accent colour (physics, economics).
- Whiteboard: strokes that draw on in reading order (a path's trim keyframed), one accent.
- Picture book for children: big simple shapes, one recurring character, large rounded labels, warm palette (and the styles guide).

## 6. Check

`look` at each moment the idea depends on and compare with the numbers: the point sits on the curve, the counter stops at the stated value, the count is unchanged. Common misses: a label over the object it names, a conclusion shown for under a second, an extra fact nobody asked for, a colour that changes meaning.
