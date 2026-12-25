---
name: smooth-shape-carried-transitions
kind: guide
description: A film whose every cut is carried by one primary shape that takes an element of the ending shot, flies with the camera through a depth space and becomes an element of the next shot. Read before building a promo or sequence joined this way, after the depth guide.
---

The depth guide says what a carried cut is. This guide is how to make a whole film of them read as one continuous gesture: one carrier, a camera that rides with it, and no seam a viewer can catch. It was learned on the sample promo (`examples/sample/compositions/moga-promo.json`) over eleven rounds of review. The numbers are what the reviewer settled on.

## 0. The four rules under everything

1. **One thing, never two.** At any moment the viewer sees one shape. It may be the shot's element or the carrier, but never both drifting apart, and never one swapping for the other in plain sight.
2. **It moves like a real thing.** It speeds up and brakes smoothly, like a car. It follows one smooth curve, carries on the way it was going, and never jitters, hops or jumps speed.
3. **The camera keeps it in view.** It is on screen, in focus and in front of what it flies past for the whole flight.
4. **Nothing pops.** Whatever appears or goes (a number on a badge, a card's text, an icon) fades, grows or pops in as an entrance of its own. It never shows up because a layer moved past it in depth.

## 1. Hand-overs: the carrier is the element

- One shape in the depth space all the shots share carries every cut (a `<Morph>` when it changes form). Between cuts it is hidden. It never appears from nowhere.
- **Copy the element every frame.** A hand-over is a few frames (about 0.12 s) in which the carrier and the shot's element are the same thing. The carrier copies the element on every frame: place, turn, size, form with its morph, and colour. Read these from the element's own evaluated props. Never use a snapshot from one moment: a snapshot crossfaded over an element that is still moving, morphing or settling shows two shapes and a jump.
- **Lift off:** fade the carrier in over the element while it copies the element, then clip the element away. Fade out whatever sits on the element (a number, a label, a card's text) over about 0.25 s before the lift-off, not all at once.
- **Land:** land when the next shot is already in (opacity ≥ 0.97). Reveal the next element under the carrier a frame or two before the carrier lands. Then fade the carrier while it keeps copying the element.
- **Land on a morph:** if the element is half-way through a morph, make the carrier's last morph go from that element's from-form as far as the element's morph has got. The form then carries on instead of snapping.
- **Stay the element when the next flight leaves from it.** A chapter badge is one example: the carrier lands on it and the next flight leaves from it. Then there is no hand-over at all. The shot's own element never shows, and the carrier plays it the whole time, set just behind the shot's card (`front: 0`, `z` a little lower), so that what sits on the element (the chapter number) shows on top.
- **Entrances come after the landing.** Whatever sits on the element the carrier lands on (a number, a mark, an icon) makes its entrance (`pop`, `grow`, `fade`) just after the landing, never before. Under the carrier it would be hidden, and then show all at once when the carrier hands over or drops behind the card.
- **Stacking:** give the carrier `front: 1` while it flies, so that it is drawn over every card in the space (and under fixed layers). It then never flickers behind a shot it flies past or one that is still fading out. Do the stacking with `front`. Never change the carrier's `z` to make it stack.
- **Colour:** on the way, the carrier changes colour to blend into what it lands on (the shape's colour, a trail's stroke). Keep the carrier's own colour for most of the flight and change it in the last fifth. Otherwise the line fades into the ground in mid-air.
- **Spin:** a spin always ends on whole turns that finish at the element's own rotation.
- **Shot backgrounds:** a nested shot's own background paints over the space. Give every shot `background="transparent"`, so that the carrier and the shots further down the road show through.

## 2. Path and pace: one smooth curve, car-like speed

- **Path:** a shape's flight is one cubic Bézier from where it leaves to where it lands. It leaves along the way the old element was going, and arrives along the way the next element goes on. Otherwise it bows to one side, at most a third of the distance. Do not add hops, zigzags or loops: they read as the shape jittering up and down.
- **Lines:** a line's flight (a trail drawn as it goes) may keep a drawn route, such as two loops or a flower, because the line itself is the gesture.
- **Pace:** about 1.4–2.3 s for a cut, at an average of about 2,000–2,400 px/s in the world it crosses. That is the reviewer's "9", against a quicker take at 10 and a slower one at 6. Much slower reads as dragging.
- **Easing:** ease each flight in and out (slow in, slow out). Lay the speed along the finished path. Never lift, clamp or nudge the path's points after the timing is laid, or the shape jumps tens of thousands of px/s in one frame. `lint` checks this: `motion/jolt`.
- **No ripple:** a carrier that reaches its target hands over and is gone. It adds no ripple of its own. If an impact needs showing, echo the carrier's own shape, not a generic circle.

## 3. Inertia: leave the way the old one was going

- The element the carrier takes is often moving (a playhead running right, a knob being dragged, a bubble rising, a badge settling). The carrier sets off **in that direction, at that speed**. The Bézier's first handle points that way.
- A line that grows out of a progress bar grows out of the end that is moving, in the direction the progress goes.
- Something that lands on a moving element arrives moving with it (the last handle points along that element's direction), so the next shot's own motion takes over without a bump.
- `lint` checks this: `motion/inertia` flags a layer that appears over a moving element, takes it over (that element goes within 0.6 s), and leaves more than 100° away from the element's direction.

## 4. The road and the camera

- **The road:** lay the shots out like a winding road in depth. Each shot has its own `x`, `y`, `z` and angle, and the next one is further down (lower `z`), not stacked on one axis. Vary where each flight goes (rise, sink, swing wide): the same "fly up" on every cut gets repetitive fast.
- **Overlap:** the next shot starts coming in about 0.8 s before the carrier lands, so that the middle of a flight is never an empty frame.
- **Follow:** the camera follows the carrier natively: `<Camera follow={ref("carrier")} followSpring={{ bounce: 0, duration: 0.42 }} />` (about 2.4 Hz, no bounce), or `move_camera { composition, camera, follow: { on: "carrier", bounce: 0, duration: 0.42 } }`. The engine works the spring out at every frame, so it lags a little and settles and never bobs past the carrier (an overshoot reads as the shape bouncing up and down on screen). Never bake the path into keys every few frames: a camera keyed that densely makes the Studio play at a few frames a second and cannot be edited by hand; `move_camera { follow }` replaces a baked path and keeps it parked in the file.
- **Offset:** while it follows, the camera's own `x`, `y`, `z` are its offset from the carrier (default `0, 0, lens`: centred at life size), keyframed like any value. Pass `offset` to `move_camera { follow }` to set it, and key a small offset to lead the carrier into a turn instead of aiming ahead by hand. `camera_rig { composition, cuts: true, at }` answers `follow.point` (where the spring has carried the carrier) and `follow.eye` at any moment.
- **Hand over:** to follow the next shot's element after a landing, follow a `<Null>` whose `x`, `y`, `z` are live keys `positionOf("carrier").x` then `positionOf("next").x` (a key pair that eases from one to the other); the spring smooths the hand-over.
- **Distance:** never let the camera come closer than about 0.85 of the lens distance, or a fast carrier is pushed out of the frame. `lint` checks this: `depth/subject-lost` flags any stretch where what the camera follows is off screen.
- **Banking:** the camera banks into a turn (roll from the sideways speed, at most about 5°) and is level again when a shot rests.
- **Fly-through:** the camera flies through the shot it leaves, and that brief whoosh of a blurred card is part of the look. `lint` notes each one for review (`depth/lens-sweep`). Confirm that it is a whoosh past the lens, not a shot that hides the carrier or the next shot. Fade a shot out once the carrier has left it, before the camera reaches it.
- **At rest:** while a shot rests, the camera drifts (a slow push and a small sway, about 10 px, keyed on its offset), so that no frame is truly still. A logo or title sequence that must read may hold completely still.
- **Exaggeration:** keep it modest. Use offsets about half of the first instinct, and a zoom at rest of at most about 10%.
- **Motion blur:** give the camera `motionBlur` (about 120°). A fast move then streaks the space along its direction, while what the camera follows stays sharp. Anything that moves fast gets directional motion blur, never a plain blur.

## 5. Focus

- `focusOn={ref("carrier")}` keeps the carrier in focus during flights; to pull, key `focusDistance` with live keys `depthOf("carrier")` then `depthOf("<next>")`. Pull the focus to the next shot's `z` before the carrier leaves the plane, and to the outro's `z` before the film ends. Otherwise the shot the viewer must read goes soft.
- `lint` checks this: `depth/out-of-focus` flags any stretch where nothing on screen is in focus.

## 6. Check

- Run `lint`. It must report no `motion/jolt`, `depth/subject-lost`, `motion/inertia` or `depth/out-of-focus`. Look at each `depth/lens-sweep` note.
- **Hand-overs:** render every frame from 0.1 s before to 0.3 s after each lift-off and each landing, cropped around the carrier's screen position. Look for two shapes at once, a form or size snapping, a dip in colour, and anything on the element appearing or vanishing in one frame.
- **Flights:** render stills at 0/25/50/75/100% of each flight and just after. Look for the carrier off screen or behind a card, a soft shot, and a line fading into the ground.
- **Measure the motion:** for each flight, count how often the carrier's screen `y` turns back. One smooth arc turns at most once. More turns mean hops in the path or a camera that overshoots.
- Then cut a reel of only the transitions for review.
