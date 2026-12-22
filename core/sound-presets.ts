// Each sound effect as the palette offers it (VeReach, 2026-12-20: hear what an effect does before adding it): the
// effect with values a person hears on any sound, where its defaults are made to leave a sound almost as it was (a
// low-pass at 12 kHz, a compressor that only evens a voice). The palette's card plays the test sound with these values
// (scripts/sound-previews.ts) and adds the effect with them, so what is heard is what is added; its values are then
// tuned in the tab column as any effect's. The voice changers (voice-presets.ts) are cards of their own. Effects that
// mend a sound (a gate, a de-esser, a de-hum, a limiter, noise reduction) have no card: on a clean sample they do nothing
// to hear, and they stay in a clip's menu.
import type { PresetEffect } from './voice-presets.ts';

export const SOUND_EFFECT_PRESETS: PresetEffect[] = [
  // a large room, wet enough to hear
  { effect: 'Reverb', values: { mix: 35, size: 75 } },
  { effect: 'Echo' },
  { effect: 'PitchShift' },
  { effect: 'Distortion' },
  // thin: the low end taken away
  { effect: 'HighPass', values: { frequency: 800, slope: 24 } },
  // muffled, as through a wall
  { effect: 'LowPass', values: { frequency: 700, slope: 24 } },
  // squeezed: loud and soft parts brought close, then made up
  { effect: 'Compressor', values: { threshold: -36, ratio: 8, makeup: 18 } },
];
