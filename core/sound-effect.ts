// One effect of a sound as its track writes it (engine/format/src/sound_effects.rs `Effect`; docs/decisions/media.md#sound-effects).

/** Its kind (`highPass`, `compressor`…) and its values by name, each still or [seconds from the sound's start, value]
 * points joined by straight lines; the value that is a name (an `<Eq>`'s `shape`, a `<Denoise>`'s `model`). */
export type SoundEffect = { kind: string; values: Record<string, number | [number, number][]>; choice?: string };

/** A kind of effect as its table describes it (list_sound_effects): its tag, its values in the fields of a Web Audio
 * Modules parameter descriptor (and whether each keys), and the value that is a name, where it has one. */
export type SoundEffectKind = {
  tag: string;
  label: string;
  params: { id: string; label: string; type: 'float' | 'int'; minValue: number; maxValue: number; defaultValue: number; units: string; keys: boolean }[];
  choice?: { id: string; label: string; values: string[] };
};
