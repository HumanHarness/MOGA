---
name: carried-transitions
kind: guide
description: A film whose every cut is carried by one primary shape that takes an element of the ending shot, flies with the camera through a depth space and becomes an element of the next shot. Read before building a promo or sequence joined this way, after the depth guide.
---

The depth guide says what a carried cut is. This is how to make a whole film of them read as one continuous gesture: one carrier, a camera that rides with it, and no seam a viewer can catch. It was learned on the sample promo (`examples/sample/compositions/moga-promo.json`) over six rounds of review; the numbers are what the reviewer settled on.

## 1. One carrier, handed over, never swapped

- One `m3e-shape` component in the outer depth space carries every cut. Between cuts it is hidden; it never appears from nowhere.
- **Lift off:** fade the carrier in (about 0.14 s) exactly over the element it takes (same box, radius, colour, rotation, `z`), then hide that element under it (clip it to nothing). Nothing disappears: the viewer sees one thing start to move.
- **Land:** reveal the next element under the carrier while it is still opaque, then fade the carrier. Land when the next shot is already in (opacity ≥ 0.97), with the carrier's final shape, size, rotation and `z` equal to the element it becomes. A spin always ends on whole turns that finish at that element's own rotation.
- On the way it changes colour to blend into what it lands on (the shape's colour, a trail's stroke). Keep the carrier's own colour for most of the flight and turn in the last fifth, or the line fades into the ground mid-air.
- A nested shot's own background paints over the space: give every shot `meta.background: "transparent"`, so the carrier and the shots further down the road show through.

## 2. Pace and path: slow, smooth, short

- One smooth curve per flight, joined at both ends like a highway ramp: it leaves along the way it should leave (section 3) and comes in along the way the target goes on. No loops, zigzags, corkscrews, bounces or flowers: they lengthen the path and force a speed that means nothing.
- Pace it slowly: about 2–2.5 s for a cut, averaging about 1,200–1,500 px/s on screen in the world it crosses. A fast flight in a short time reads as noise, not energy.
- Start like a car pulling away: speed builds gently (an ease like `[0.62, 0, 0.3, 1]`), then brakes into the landing. Never jump off the mark.
- Change slowly on the way: at most one change of form, no spins (turn only as far as the target's own angle), colour and size spread over the whole flight.

## 3. Inertia: leave the way the old one was going

- The element the carrier takes is often moving (a playhead running right, a knob dragged, a bubble rising, a badge settling). The carrier sets off **in that direction, at that speed**, and only then turns on an arc toward where it lands. Leaving against that motion reads as a jump.
- A line that grows out of a progress bar grows out of the end that is moving, the way the progress goes, then whips back.
- Something that lands on a moving element arrives moving with it (a tail along that element's direction), so the next shot's own motion takes over without a bump.
- A carrier that keeps speed into its landing strikes: the target answers with an M3 ripple (the primary colour at low opacity, spreading from the point of impact, clipped to the target, about 0.6–0.9 s) and gives a little under the blow (scale about 0.96) and springs back. A line that runs out of a progress bar and crashes into the next track from its far end is the model.
- `lint` checks this: `motion/inertia` flags a layer that appears over a moving element, takes it over (that element goes within 0.6 s) and leaves more than 100° away from its direction.

## 4. The road and the camera

- Lay the shots out like a winding road in depth: each at its own `x`, `y`, `z` and angle, the next further down (lower `z`), not stacked on one axis. Vary where each flight goes (rise, sink, swing wide); the same "fly up" every cut gets repetitive fast.
- The next shot starts coming in about 0.8 s before the carrier lands, so the middle of a flight is never an empty frame.
- The camera follows the carrier: a critically damped spring (about 1.8 Hz, damping 1) chasing the carrier's position, keyed every few frames, so it lags a little and settles without overshoot or shake. It banks gently into a turn (roll from sideways speed, at most about 3°) and is level again when a shot rests.
- A shot the carrier has left fades out early in the flight (from about 12% to 47% of it), before the camera reaches where it stands: flown through, it sweeps the lens as one huge blur and vanishes. `lint` checks this: `depth/lens-sweep`.
- While a shot rests the camera drifts (a slow push and a small sway, about 10 px), so no frame is truly still; a logo or title sequence that must read may hold completely still.
- Keep exaggeration modest: offsets about half of the first instinct, and a zoom at rest of at most about 10%.
- Give the camera `motionBlur` (about 120°): a fast move streaks the space along its direction while what it follows stays sharp. Anything that moves fast gets motion blur, never a plain blur.

## 5. Focus

- `focus: "@<carrier>"` follows the carrier during flights. Pull it to the next shot's `z` before the carrier leaves the plane (and to the outro's `z` before it ends), or the shot the viewer must read goes soft.
- `lint` checks this: `depth/out-of-focus` flags any stretch where nothing on screen is in focus.

## 6. Check

Render stills at liftoff, 20/40/60/80% of each flight, landing and just after, as a grid, and look for: a seam (something vanishing or popping at a hand-off), a landing off the element's geometry, rotation or depth, a carrier leaving against the motion it took, a line fading into the background mid-flight, a shot sweeping the lens, and a soft shot. Then cut a reel of only the transitions for review.
