---
extends: m3-expressive
seed: classic-blue
variant: tonal-spot
maxHold: 3
motion:
  presets:
    focus:
      role: emphasis
      description: A text field takes focus (its outline and label move).
      steps:
        - { prop: 'attr:focused', from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.default}' }
    type-on:
      role: progress
      description: Types a field's value at a steady pace over 0.9 s.
      steps:
        - { prop: 'attr:typed', from: 0, to: 1, ease: linear, dur: 0.9 }
    caret:
      role: progress
      description: Runs a field's clock for 3.2 s so its caret blinks while the scene holds.
      steps:
        - { prop: 'attr:phase', from: 0, to: 3.2, ease: linear, dur: 3.2 }
---

# Tobs

Promo videos for Tobs (Team of Bots). They show the real product, so they look like it: M3 Expressive's components,
colours and corner radii, in light and in dark.

- **Real product, real faces.** Product UI is the product's, avatars and the logo are the real ones; no stand-in
  shapes once the real asset exists.
- **What we say.** Bots run on the user's own computer, and the user reaches them from their phone, their desktop and
  group chats. Never imply a cloud service or that the bots act without being asked.
- **Voice.** Short, concrete lines in the second person; one claim per scene.
- **Pace.** Nothing sits still for more than three seconds; an end card breathes until the cut.
