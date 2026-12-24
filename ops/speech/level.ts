// Quiet speech brought up to a level the VAD and the speech model hear (#2444). Silero VAD scores by level as well as
// by shape, so a recording whose speech peaks near −45 dBFS (a lavalier set low, gain turned down) scores 0 throughout
// and was written down as silence. The sound is raised by a gain that follows its loudness slowly: each BLOCK's gain
// brings the loudest peak within SPAN either side of it up to TARGET, never lowers anything and never raises by more
// than MOST, so a recording made at a working level is left as it is and room tone or hum alone stays below what the
// VAD takes for speech.
// The gain moves from one block's to the next sample by sample, so it adds no click and moves no sound in time: word
// times are those of the file. It is a function of the samples alone, read in order, so the pass that finds speech
// and the pass that reads it get the same scaled sound, whichever part of it a run resumes from.
const BLOCK = 512;
/** Seconds either side of a block whose loudest peak sets its gain: longer than a pause between sentences, so the gain
 * holds through one, shorter than a change of speaker or microphone. */
const SPAN = 2;
/** The peak level quiet speech is raised to (−18 dBFS). The speech model hears better at it than lower: on 40 FLEURS
 * sentences each of en, zh and ja, Japanese raised from −42 dBFS to −26 dBFS gave 11.8 % CER, to −18 dBFS 9.6 %. Raising
 * to −12 dBFS changed the Chinese ones recorded at −25 to −17 dBFS; to −18 dBFS gives the same CER as not raising. */
const TARGET = 0.125;
/** The most it is raised (+30 dB): speech peaking at −48 dBFS reaches TARGET, quieter speech gets closer. */
const MOST = 32;

/** The sound, read as a stream of 16 kHz samples, with its quiet stretches raised. It holds 2 × SPAN of sound. */
export async function* leveled(sound: AsyncIterable<Float32Array>, rate = 16_000): AsyncGenerator<Float32Array> {
  const reach = Math.max(1, Math.round((SPAN * rate) / BLOCK));
  /** blocks read, with their peaks, from the one whose gain is decided next */
  const blocks: Float32Array[] = [];
  const peaks: number[] = [];
  /** peaks of the blocks already given out, the last `reach` of them */
  const before: number[] = [];
  let part = new Float32Array(BLOCK);
  let filled = 0;
  let last = 1;
  const give = (end: boolean): Float32Array[] => {
    const out: Float32Array[] = [];
    while (blocks.length > reach || (end && blocks.length)) {
      let loudest = 0;
      for (const p of before) loudest = Math.max(loudest, p);
      for (let i = 0; i <= reach && i < peaks.length; i++) loudest = Math.max(loudest, peaks[i]!);
      const gain = loudest > 0 ? Math.min(MOST, Math.max(1, TARGET / loudest)) : 1;
      const block = blocks.shift()!;
      const peak = peaks.shift()!;
      if (gain !== 1 || last !== 1) for (let s = 0; s < block.length; s++) block[s]! *= last + ((gain - last) * (s + 1)) / block.length;
      last = gain;
      out.push(block);
      before.push(peak);
      if (before.length > reach) before.shift();
    }
    return out;
  };
  const add = (block: Float32Array) => {
    let peak = 0;
    for (let s = 0; s < block.length; s++) peak = Math.max(peak, Math.abs(block[s]!));
    blocks.push(block);
    peaks.push(peak);
  };
  for await (const chunk of sound) {
    for (let at = 0; at < chunk.length;) {
      const take = Math.min(BLOCK - filled, chunk.length - at);
      part.set(chunk.subarray(at, at + take), filled);
      filled += take;
      at += take;
      if (filled === BLOCK) {
        add(part);
        part = new Float32Array(BLOCK);
        filled = 0;
      }
    }
    const out = give(false);
    if (out.length) yield concat(out);
  }
  if (filled) add(part.subarray(0, filled));
  const out = give(true);
  if (out.length) yield concat(out);
}

function concat(parts: Float32Array[]): Float32Array {
  if (parts.length === 1) return parts[0]!;
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}
