---
name: carried-transitions
kind: guide
description: A film whose every cut is carried by one primary shape that takes an element of the ending shot, flies with the camera through a depth space and becomes an element of the next shot. Read before building a promo or sequence joined this way, after the depth guide.
---

The depth guide says what a carried cut is. This is how to make a whole film of them read as one continuous gesture: one carrier, a camera that rides with it, and no seam a viewer can catch. It was learned on the sample promo (`examples/sample/compositions/moga-promo.json`) over seven rounds of review; the numbers are what the reviewer settled on.

## 1. One carrier, handed over, never swapped

- One `m3e-shape` component in the outer depth space carries every cut. Between cuts it is hidden; it never appears from nowhere.
- Give it `front: 1`: it draws over every card in the space (and under fixed layers), so it never flickers behind a shot it flies past or one that is still fading out.
- **Be the element, frame by frame.** Every hand-over is the carrier and a shot's element being the same thing at once: for the few frames of the hand-over (about 0.12 s) the carrier copies the element every frame (place, turn, size, form and its morph, colour), read from the element's own evaluated props, never a snapshot from one moment. A snapshot crossfaded over an element that is still moving, morphing or settling shows two shapes and a jump: that was the shape-jump complaint.
- **Lift off:** the carrier fades in over the element while copying it, then the element is clipped away. What sits on the element (a number, a label, a card's text) fades out over about 0.25 s before, not at once.
- **Land:** reveal the next element a frame or two before the carrier lands, under it, then fade the carrier while it keeps copying the element. Land when the next shot is already in (opacity ≥ 0.97). If the element is half-way through a morph, the carrier's last morph goes from that element's from-form as far as its morph has got, so the form carries on instead of snapping.
- **Stay it when it leaves from the same element.** Where a flight lands on the element the next one leaves from (a chapter badge), there is no hand-over at all: the shot's element never shows, and the carrier plays it the whole time, set behind the shot's card (`front: 0`, `z` just behind) so what sits on it (the chapter number) shows on top.
- A spin always ends on whole turns that finish at the element's own rotation.
- What sits on an element the carrier lands on (a number, a mark, an icon) makes its entrance just after the landing, never before: under the carrier it would be hidden and then show all at once when the carrier hands over or drops behind the card.
- On the way it changes colour to blend into what it lands on (the shape's colour, a trail's stroke). Keep the carrier's own colour for most of the flight and turn in the last fifth, or the line fades into the ground mid-air.
- A nested shot's own background paints over the space: give every shot `meta.background: "transparent"`, so the carrier and the shots further down the road show through.

## 2. Pace and path: lively, not frantic

- A shape's flight is one cubic Bézier from where it leaves to where it lands: it leaves along the way the old element was going, arrives along the way the next one goes on, and otherwise bows to one side (at most a third of the distance). No hops, zigzags or loops: those read as the shape jittering up and down. A line's flight may keep its drawn route (loops, a flower), because the line is the gesture.
- Pace: about 1.4–2.3 s for a cut, averaging about 2,000–2,400 px/s in the world it crosses (a reviewer's "9 out of 10" against a quicker take). Much slower reads as dragging.
- Ease each flight in and out (slow in, slow out) with a little anticipation; a spin may ride along, ending on whole turns.
- Speed up and brake like a car: never lift, clamp or nudge a path's points after its timing is laid, or the shape jumps tens of thousands of px/s in one frame. Use `front` for stacking instead of moving it in `z`. `lint` checks this: `motion/jolt`.
- A carrier that hits its target hands over and is gone; it adds no ripple of its own. If an impact needs showing, it is the carrier's own shape echoed, not a generic circle.

## 3. Inertia: leave the way the old one was going

- The element the carrier takes is often moving (a playhead running right, a knob dragged, a bubble rising, a badge settling). The carrier sets off **in that direction, at that speed**, and only then turns on an arc toward where it lands. Leaving against that motion reads as a jump.
- A line that grows out of a progress bar grows out of the end that is moving, the way the progress goes, then whips back.
- Something that lands on a moving element arrives moving with it (a tail along that element's direction), so the next shot's own motion takes over without a bump.
- `lint` checks this: `motion/inertia` flags a layer that appears over a moving element, takes it over (that element goes within 0.6 s) and leaves more than 100° away from its direction.

## 4. The road and the camera

- Lay the shots out like a winding road in depth: each at its own `x`, `y`, `z` and angle, the next further down (lower `z`), not stacked on one axis. Vary where each flight goes (rise, sink, swing wide); the same "fly up" every cut gets repetitive fast.
- The next shot starts coming in about 0.8 s before the carrier lands, so the middle of a flight is never an empty frame.
- The camera follows the carrier: a critically damped spring (about 2.4 Hz, damping 1), so it never bobs past chasing the carrier's position, keyed every few frames, so it lags a little, overshoots a little and settles. Aim it at the carrier's actual keys about 0.1 s ahead (a spring always trails), and never let it come closer than about 0.85 of the lens distance, or a fast carrier is pushed out of the frame. `lint` checks this: `depth/subject-lost` flags any stretch where what the camera follows is off screen. It banks into a turn (roll from sideways speed, at most about 5°) and is level again when a shot rests.
- The camera flies through the shot it leaves; that brief whoosh of a blurred card is part of the look. `lint` notes each one for review (`depth/lens-sweep`): confirm it is a whoosh past the lens, not a shot that hides the carrier or the next shot.
- While a shot rests the camera drifts (a slow push and a small sway, about 10 px), so no frame is truly still; a logo or title sequence that must read may hold completely still.
- Keep exaggeration modest: offsets about half of the first instinct, and a zoom at rest of at most about 10%.
- Give the camera `motionBlur` (about 120°): a fast move streaks the space along its direction while what it follows stays sharp. Anything that moves fast gets motion blur, never a plain blur.

## 5. Focus

- `focus: "@<carrier>"` follows the carrier during flights. Pull it to the next shot's `z` before the carrier leaves the plane (and to the outro's `z` before it ends), or the shot the viewer must read goes soft.
- `lint` checks this: `depth/out-of-focus` flags any stretch where nothing on screen is in focus.

## 6. Check

Render stills at liftoff, 20/40/60/80% of each flight, landing and just after, as a grid, and look for: a seam (something vanishing or popping at a hand-off), a landing off the element's geometry, rotation or depth, a carrier leaving against the motion it took, a line fading into the background mid-flight, and a soft shot. Then cut a reel of only the transitions for review.
