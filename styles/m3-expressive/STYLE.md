---
name: m3-expressive
version: 1
description: Material 3 Expressive on video — the m3e-kit's colour schemes and springs, calm entrances one after another, nothing static for long.
seed: classic-blue
variant: tonal-spot
maxHold: 3
motion:
  limits:
    # fraction of the move a spring may swing past its target, per role
    overshoot: { enter: 0.12, exit: 0.02, emphasis: 0.12, hold: 0.02, progress: 0 }
    # seconds until it settles, per role: exits are quicker than entrances
    settle: { enter: 1, exit: 0.5, emphasis: 1, hold: 4, progress: 30 }
    # px/s for a 1080-pixel-tall frame
    maxSpeed: 1800
    minStagger: 0.03
  presets:
    fade:
      role: enter
      description: Fades in. For secondary copy and labels that appear on something already there.
      steps:
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.default}' }
    fade-slow:
      role: enter
      description: A softer fade for a closing line or a quiet caption.
      steps:
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.slow}' }
    rise:
      role: enter
      description: Rises into place while fading in. For headlines and text. by = how far it travels (px).
      steps:
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.default}' }
        - { prop: y, from: '+60', ease: '{md.sys.motion.spring.standard.spatial.default}' }
    rise-soft:
      role: enter
      description: Like rise with a slower fade, for the line under a headline.
      steps:
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.slow}' }
        - { prop: y, from: '+40', ease: '{md.sys.motion.spring.standard.spatial.default}' }
    pop:
      role: enter
      description: Grows from nothing with one overshoot. For cards, chips and buttons, not full-frame panels.
      steps:
        - { prop: scale, from: 0, ease: '{md.sys.motion.spring.expressive.spatial.fast}' }
    grow:
      role: enter
      description: Grows from 60 % while fading in. For cards, panels and a logo, where growing from nothing would move their edges too fast.
      steps:
        - { prop: scale, from: 0.6, ease: '{md.sys.motion.spring.expressive.spatial.fast}' }
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.fast}' }
    draw:
      role: enter
      description: Draws a bar or rule out from its centre to its width.
      steps:
        - { prop: w, from: 0, ease: '{md.sys.motion.spring.expressive.spatial.fast}' }
    draw-on:
      role: enter
      description: A shape layer's stroke draws itself on from its start to its end (draw 0 → 1). For underlines, arrows, checkmarks and outlines.
      steps:
        - { prop: draw, from: 0, to: 1, ease: '{video.motion.ease.draw}' }
    press:
      role: emphasis
      description: A component is pressed and released (its pressed prop goes 0 → 1 → 0), like a tap.
      steps:
        - { prop: 'attr:pressed', from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.fast}' }
        - { prop: 'attr:pressed', to: 0, at: '8f', ease: '{md.sys.motion.spring.standard.spatial.fast}' }
    squish:
      role: emphasis
      description: 'A control is pressed by hand (a rect button, a card): it squishes to 95 % and springs back after 5 frames. Pair it with halo behind it and tap on the pointer.'
      steps:
        - { prop: scale, to: '-0.05', ease: '{md.sys.motion.spring.standard.spatial.fast}' }
        - { prop: scale, at: '5f', ease: '{md.sys.motion.spring.standard.spatial.fast}' }
    halo:
      role: emphasis
      description: 'A soft ring behind a pressed control (a separate layer above the page, at rest at opacity 0): it swells from 92 % to 112 % while it flashes to half opacity and fades by 7 frames.'
      steps:
        - { prop: opacity, from: 0, to: 0.5, ease: '{md.sys.motion.spring.standard.effects.fast}' }
        - { prop: scale, from: '-0.08', to: '+0.12', ease: '{md.sys.motion.spring.standard.spatial.default}' }
        - { prop: opacity, to: 0, at: '7f', ease: '{md.sys.motion.spring.standard.effects.default}' }
    tap:
      role: emphasis
      description: The pointer or fingertip taps (scale to 82 %, back after 4 frames), on the frame its target squishes or presses.
      steps:
        - { prop: scale, to: '-0.18', ease: '{md.sys.motion.spring.standard.spatial.fast}' }
        - { prop: scale, at: '4f', ease: '{md.sys.motion.spring.standard.spatial.fast}' }
    breathe:
      role: emphasis
      description: A slow 4 % push on something held, so the hold still breathes.
      steps:
        - { prop: scale, to: '+0.04', ease: '{md.sys.motion.spring.standard.spatial.slow}' }
    chars-rise:
      role: enter
      description: 'A headline enters character by character, each rising a little with a slight spring, one frame apart. The text layer sets split (char, or word for Latin) and stagger (seconds, default one frame).'
      steps:
        - { prop: 'char:opacity', from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.default}' }
        - { prop: 'char:y', from: '+24', ease: '{md.sys.motion.spring.expressive.spatial.default}' }
    chars-focus:
      role: enter
      description: Each character sharpens out of a blur, one after another (split text). No slide, only focus, like the reference headline.
      steps:
        - { prop: 'char:opacity', from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.default}' }
        - { prop: 'char:blur', from: 12, to: 0, ease: '{md.sys.motion.spring.standard.effects.default}' }
    chars-in:
      role: enter
      description: 'Each character fades in, sharpens from a 10 px blur and rises 14 px, all three together on the soft measured spring, about one frame apart (split text). The finest of the per-character entrances.'
      steps:
        - { prop: 'char:opacity', from: 0, to: 1, ease: '{video.motion.spring.soft}' }
        - { prop: 'char:blur', from: 10, to: 0, ease: '{video.motion.spring.soft}' }
        - { prop: 'char:y', from: '+14', ease: '{video.motion.spring.soft}' }
    tracking-in:
      role: enter
      description: Letters arrive piled together and spread to their spacing. For a short word or a name.
      steps:
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.fast}' }
        - { prop: letterSpacing, from: -0.4, ease: '{md.sys.motion.spring.standard.spatial.fast}' }
    shift:
      role: emphasis
      description: Moves aside to make room (by = px, negative is left). A long slow start, a quick dash and a long landing, fitted to the reference.
      steps:
        - { prop: x, to: '+100', ease: '{video.motion.ease.shift}' }
    glide:
      role: emphasis
      description: A soft move with no swing at all (by = px). For a word or card nudged by something arriving next to it.
      steps:
        - { prop: x, to: '+100', ease: '{video.motion.spring.soft}' }
    fade-out:
      role: exit
      description: Fades away. Quicker than any entrance.
      steps:
        - { prop: opacity, to: 0, ease: '{md.sys.motion.spring.standard.effects.fast}' }
    sink:
      role: exit
      description: Drops a little while fading away.
      steps:
        - { prop: opacity, to: 0, ease: '{md.sys.motion.spring.standard.effects.fast}' }
        - { prop: y, to: '+30', ease: '{md.sys.motion.spring.standard.spatial.fast}' }
---

# M3 Expressive

The style a project is in until its TASTE.md says otherwise. Colour, shape and type come from the m3e-kit, so a
video matches the product it shows, in light and in dark.

- **One idea per beat.** One headline at a time; the eye knows where to go within half a second of a cut.
- **Entrances arrive one after another**, never two on the same frame: a card, then its label, then the next card.
  Spatial springs may overshoot once (cards, chips, buttons); colour and opacity never do.
- **Exits are quicker than entrances** and do not bounce.
- **Nothing sits still for more than about three seconds.** A hold breathes: a slow push (`breathe`) or an idle
  drift.
- **Cuts are motivated**: push between chapters, zoom after a title, fade when a zoom would show an edge.
- **The presets are examples, not a template.** Use one, or write a new one in the same vocabulary in TASTE.md:
  springs from `md.sys.motion.spring.*`, spatial springs for position and size, effects springs for opacity and
  colour.
