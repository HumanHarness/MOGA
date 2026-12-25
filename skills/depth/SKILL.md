---
name: depth
kind: guide
description: Motion graphics in a depth space - cards that fly, turn or flip in on z, a line or element carried across shots, a camera that pushes or pulls. Read before giving a composition a camera lens or keyframing z.
---

Depth in a motion graphic is there to join things up, not to show off 3D: one space where the elements of a sequence live together, travel between beats and hand off to each other. It is judged on three things: the frame stays clean and readable, every transition is carried by something already on screen, and the motion feels like one continuous gesture rather than a string of moves. The elements guide has the attributes (`<Camera lens>`, `z`, `rotateX`/`rotateY`, `threeD`, `focusOn`, `parent`, a `<Path>`'s `points`). This is how to use them.

## 1. One space, elements not shots

- Put the beats that hand elements to each other in one composition, under one `<Camera>` with a `lens`. A `<Group>` folds the rows of a beat and changes nothing in the picture: each of its elements stands at its own `z`, so an element outside the group can pass between two inside it. A nested composition or a component you place (`<Shot id="intro" x y z />`) takes one place in the depth order, by its own `z`: use one for a card or a shot that travels whole, never for a beat that something flies through.
- Move the cards inside a shot (a player, a feedback panel, a chart card), never a whole full-frame composition as a panel. A full frame spinning reads as a slideshow transition, not motion design.
- Keep the ground the project's clean surface. Depth reads from scale, blur and overlap, never from a dark void, a vignette or a border around the frame.

## 2. Cards

- A card is several elements (its background, text, icons). Key one `<Null id="card" />` with the card's place and turn, and give the background and what lies on it `parent="card"` and `threeD`: they travel, turn and scale with it as one plane, so nothing slips behind its own background.
- Outgoing cards turn away and go back (lower z, about −1400) and fade in the last 0.2 s. They do not rush through the camera across what must stay readable.
- Incoming cards flip in from depth: from `rotateY` ±70–80° at z about −1600 to 0° at z 0, about 0.8–1.2 s, a strong ease out. Stagger two cards by 3–5 frames, mirrored (left card from −, right card from +).
- A card that clips its content (a before/after split, a mask) opens its clip while it flies and closes it when it lands, or the clip box cuts the card off mid-turn.

## 3. Carry the cut with what is already there

- Never bring in a ball, a new line or a shape from nowhere to bridge two beats. Pick an element both beats can own: the player's progress bar becomes the next beat's timeline, a stroke becomes the next stroke, a dot becomes the next button, a play head stays a play head.
- The carrier changes shape on the way (stretches, thins into a line, thickens into a track) and lands exactly on the geometry of its next role, then that role's own motion takes over.
- A line that travels through the space (loops toward the camera, draws a flower, passes behind one card and out in front of another) is one `<Path>` with `points` (`[x, y, z]` each): a smooth curve drawn in pieces at their own depths. Points behind a card get a z below it, those in front a z above. Grow it with `trimEnd` 0→1, or send a stroke along it by keying `trimStart` and `trimEnd` close together. A flourish (a loop, a flower) earns its place by staying short.
- A carrier that takes a moving element (a playhead, a dragged knob) leaves the way it was going and turns on an arc; for a whole film of carried cuts, read the `smooth-shape-carried-transitions` guide.
- A shape carrier changes form without a cut: `<Morph>` turns one of the shapes it holds into the other as its `progress` goes; a `<Rect>` with a large `radius` stretched thin keeps round ends (a bar, a line), and a `stroke` with no `fill` makes a ring that can circle something.

## 4. Camera

- One move per beat, in one direction, eased in and out. A push in or pull out takes about 1–2 s.
- Key the camera sparsely: two or three keys a move. A camera that goes in, out, left and right within a second reads as shake, however smooth each key is.
- For a transition, a pull back (about 0.8 s) then one push in that settles as the new beat lands is plenty. Keep `x`/`y` still unless the brief asks for a pan. Leave `lens` and `aperture` as set; pull focus with `focusOn`, or by keying `focusDistance` with `depthOf("<element>")`.

## 5. Speed

- Something that travels keeps one continuous speed curve over its whole path: brisk off the mark, even through the middle, braking into where it lands. Never even speed per piece with jumps between pieces; that reads as stutter.
- The whole carried transition stays under about 2 s on screen. Remember a nested composition's `speed`: 2.6 s inside a composition played at speed 1.3 is 2 s on screen.

## 6. Check

`look` at the transition every few frames for these: a card's text disappearing behind its own background (a member not on the card), a frame where nothing is on screen at the hand-off, a carrier that lands off its next role's geometry, a camera key that reverses direction mid-beat, and anything clipped at the frame edge at the camera's widest point.
