---
name: characters
kind: guide
description: People, animals, mascots or story characters that walk, run, jump, reach, react or hold things. Read before animating them, for rigs with joints, actions with phases, planted feet and props that stay in hand.
---

Viewers forgive simple shapes but not dead motion. The weak version is always the same: a still picture slid across the screen with a bob, and poses that switch at a time threshold. A figure of a few shapes that moves in real phases reads as alive.

## 1. A rig, not a picture

- Build an acting figure as joints: pelvis → spine → chest → neck → head; shoulder → elbow → wrist; hip → knee → ankle (animals: upper and lower legs and paws, a neck and a tail chain). In layers, that is a nested composition per limb with its anchor at the joint, each rotated by keyframes; in a code layer (canvas, SVG or three.js) it is a tree of transforms.
- A pose is a set of joint angles. Animate by easing between poses, never by swapping one set for another at a time.
- Proportions make it recognisable: a dog needs a snout, ears, a tail and a deep chest; a child a big head and short limbs. Check the silhouette at its size.
- Joints bend only their natural way and range (elbows 0–150°, knees never forward).

## 2. One performance in world time

Each character's position, facing, pose and props are a function of the film's time. Sections and cuts look at that one world: a cut never resets where someone is or how far an action has got.

## 3. Phases of every action

Anticipation (a small move away from the goal) → the action → contact on the key frame → overshoot and settle → a hold that stays alive (breathing, a blink, a sway) → an eased release. A jump crouches before take-off and absorbs the landing; a catch reaches before the ball arrives; surprise takes a beat before the reaction.

## 4. Getting around

- **Planted feet:** while a foot carries weight it does not move in the world. Drive the walk cycle from distance travelled (phase = distance / stride length), not from time, so speeding up or slowing down never slides the feet.
- **Walk:** one foot always down; opposite arm and leg swing together; the hips rise mid-step and dip at contact.
- **Run:** a moment with both feet off the ground; knees drive forward; arms bent about 90°; the body leans a little forward.
- **Four legs, trot:** diagonal pairs together. **Gallop:** the hind legs push off close together, the front legs reach, a moment in the air; the spine bends and stretches; ears and tail lag.
- **Small 2D characters:** a bouncing walk is fine if the feet land: squash on landing, stretch on take-off.

## 5. Props and contact

A held object belongs to the hand (nested in it) from the moment of contact. A hand-over passes it on a contact frame; a throw follows an arc; a catch attaches exactly where it lands. Things leave the frame by moving, not by vanishing.

## 6. Faces

Eyes, brows, mouth and the head's tilt carry feeling; worried and angry differ only in which end of the brow is up, so check at size. An expression changes over 4–8 frames. Blink every 2–5 s at seeded times; breathe in holds; hair, ears and cloth lag behind the body.

## 7. Groups

Characters react 4–8 frames after the cause. A group starts the same action 3–6 frames apart, with small differences in speed and pose. A crowd varies height, colour and speed, and nobody overlaps.

## 8. Check

`look` from anticipation to settle around each key action (from/to, frames 0.1 s apart): sliding feet, popping poses, limbs through the body, an object jumping between hands. No stretch longer than about 1.5 s where the main character is fully still, except a hold with breathing.
