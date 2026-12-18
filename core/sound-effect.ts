// One effect of a sound as its track writes it (engine/format/src/sound_effects.rs `Effect`; docs/decisions/media.md#sound-effects).

/** Its kind (`highPass`, `compressor`…) and its values by name, each still or [seconds from the sound's start, value]
 * points joined by straight lines; the value that is a name (an `<Eq>`'s `shape`, a `<Denoise>`'s `model`). */
export type SoundEffect = { kind: string; values: Record<string, number | [number, number][]>; choice?: string };
