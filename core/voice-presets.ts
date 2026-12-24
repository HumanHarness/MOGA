// The voice changers a person picks by name (docs/decisions/media.md#voice-effects): each is the effects put on a sound
// in one edit, in order, with the values that make it, so it is then tuned and keyframed as any effect is. The same list
// serves the Studio's right-click menu and add_voice_preset, so a person and an agent make the same voice.

/** One effect of a preset: its tag and the values it sets (the rest stay at their defaults). */
export type PresetEffect = { effect: string; values?: Record<string, number> };

/** A voice by name, and the effects that make it. */
export type VoicePreset = { id: string; effects: PresetEffect[] };

export const VOICE_PRESETS: VoicePreset[] = [
  // up a fifth, its speed kept
  { id: 'chipmunk', effects: [{ effect: 'PitchShift', values: { semitones: 7 } }] },
  { id: 'giant', effects: [{ effect: 'PitchShift', values: { semitones: -7 } }] },
  // a 50 Hz carrier: the classic robot of film and TV
  { id: 'robot', effects: [{ effect: 'RingModulator', values: { frequency: 50 } }] },
  // a phone line passes about 300 Hz to 3.4 kHz, with a little grit
  {
    id: 'telephone',
    effects: [
      { effect: 'HighPass', values: { frequency: 400, slope: 24 } },
      { effect: 'LowPass', values: { frequency: 3200, slope: 24 } },
      { effect: 'Distortion', values: { drive: 8 } },
    ],
  },
  {
    id: 'megaphone',
    effects: [
      { effect: 'HighPass', values: { frequency: 600, slope: 24 } },
      { effect: 'LowPass', values: { frequency: 4000, slope: 24 } },
      { effect: 'Distortion', values: { drive: 20 } },
    ],
  },
  { id: 'hall', effects: [{ effect: 'Echo', values: { time: 350, feedback: 45 } }] },
];
