---
extends: m3-expressive
motion:
  presets:
    fade-out:
      role: exit
      description: 'Fades away over 0.4 s, easing in and out, so a line leaves rather than blinks out. Still quicker than any entrance.'
      steps:
        - { prop: opacity, to: 0, ease: inOutSine, dur: 0.4 }
    sink:
      role: exit
      description: 'Drops 24 px while it fades away over 0.4 s, easing in and out.'
      steps:
        - { prop: opacity, to: 0, ease: inOutSine, dur: 0.4 }
        - { prop: y, to: '+24', ease: inOutCubic, dur: 0.4 }
    tile-in:
      role: enter
      description: A large tile or container grows in from 85 % while it fades in, on the expressive spatial spring.
      steps:
        - { prop: scale, from: 0.85, ease: '{md.sys.motion.spring.expressive.spatial.default}' }
        - { prop: opacity, from: 0, to: 1, ease: '{md.sys.motion.spring.expressive.effects.default}' }
    press-state:
      role: emphasis
      description: 'A pressed M3 button keeps its shape: its state layer is held on while the ripple (press-ripple, on a layer clipped to it) spreads.'
      steps:
        - { prop: 'attr:hovered', to: 1, ease: '{md.sys.motion.spring.standard.effects.fast}' }
    press-ripple:
      role: emphasis
      description: 'The M3 press ripple (the button keeps its shape): a circle of the on- colour (a separate layer clipped to the control, at rest at opacity 0) spreads from where the pointer pressed, flashes to the pressed state-layer opacity and fades.'
      steps:
        - { prop: scale, from: 0.08, to: 1, ease: '{md.sys.motion.spring.standard.spatial.slow}' }
        - { prop: opacity, from: 0, to: 0.24, ease: '{md.sys.motion.spring.standard.effects.fast}' }
        - { prop: opacity, to: 0, at: '12f', ease: '{md.sys.motion.spring.standard.effects.slow}' }
    loader-clock:
      role: progress
      description: Runs an M3E loading indicator's own loop (its phase follows the clock, 4.2 s).
      steps:
        - { prop: 'attr:phase', from: 0, to: 4.2, ease: linear, dur: 4.2 }
---

# MOGA motion pieces

Logo, wordmark and the pieces the videos are built from, each on its own. Colours, shapes, type and springs come
only from the M3 Expressive tokens.
