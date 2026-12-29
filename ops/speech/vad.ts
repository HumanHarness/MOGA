// Where people speak in 16 kHz sound (#1871): Silero VAD (v5, MIT) scores every 32 ms window for speech, and the
// scores become segments with hysteresis: speech starts where a score reaches START and ends after a run below STOP
// lasting SILENCE. A segment shorter than MIN_SPEECH is dropped, each keeps PAD of sound on either side, and one longer
// than the speech model reads well (MAX) is split where its score is lowest in its last stretch. The silences between
// segments are what cutting pauses removes (#1859).
import type { InferenceSession, Tensor } from 'onnxruntime-web';
import { RATE } from './fbank.ts';
import { onnx, type Ort } from './runtime.ts';

const WINDOW = 512;
const CONTEXT = 64;
const START = 0.5;
const STOP = 0.35;
const SILENCE = 0.3;
const MIN_SPEECH = 0.25;
const PAD = 0.1;
const MAX = 28;
/** How far back from MAX a long segment looks for its quietest window to split at. */
const SPLIT_SPAN = 8;

export type Segment = { start: number; end: number };

/** Speech probability per window of WINDOW samples of a sound read as a stream (a trailing part window is not scored),
 * and how many samples the sound had. Only the scores are kept (4 bytes per 32 ms), so a long sound takes the memory a
 * short one does. `gaps`: digital silence is a part taken out, not sound: it scores 0 without the model being asked. */
export async function speechScores(
  sound: AsyncIterable<Float32Array>,
  model: Uint8Array,
  o: { ort?: Ort; signal?: AbortSignal; gaps?: boolean } = {},
): Promise<{ scores: Float32Array; samples: number }> {
  const ort = o.ort ?? (await onnx());
  const session: InferenceSession = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  try {
    let out = new Float32Array(4096);
    let windows = 0;
    let samples = 0;
    const keep = (score: number) => {
      if (windows === out.length) {
        const grown = new Float32Array(out.length * 2);
        grown.set(out);
        out = grown;
      }
      out[windows++] = score;
    };
    let state: Tensor = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
    const sr = new ort.Tensor('int64', BigInt64Array.from([BigInt(RATE)]), []);
    // CONTEXT samples before the window (silence before the first), then the window as it fills
    const input = new Float32Array(CONTEXT + WINDOW);
    let filled = 0;
    for await (const chunk of sound) {
      samples += chunk.length;
      for (let at = 0; at < chunk.length;) {
        const take = Math.min(WINDOW - filled, chunk.length - at);
        input.set(chunk.subarray(at, at + take), CONTEXT + filled);
        filled += take;
        at += take;
        if (filled < WINDOW) break;
        if (windows % 500 === 0) o.signal?.throwIfAborted();
        if (o.gaps && input.every((x) => x === 0)) {
          keep(0);
          filled = 0;
          continue;
        }
        const r = await session.run({ input: new ort.Tensor('float32', input.slice(), [1, CONTEXT + WINDOW]), state, sr });
        keep((r.output!.data as Float32Array)[0]!);
        state = r.stateN!;
        // the window's last CONTEXT samples are the next one's context
        input.copyWithin(0, WINDOW, WINDOW + CONTEXT);
        filled = 0;
      }
    }
    return { scores: out.slice(0, windows), samples };
  } finally {
    await session.release();
  }
}

/** Speech segments in seconds from window scores, within a sound `duration` seconds long. */
export function segmentsOf(scores: Float32Array, duration: number): Segment[] {
  const step = WINDOW / RATE;
  const raw: Segment[] = [];
  let start = -1;
  let quietSince = -1;
  for (let w = 0; w < scores.length; w++) {
    const p = scores[w]!;
    const t = w * step;
    if (start < 0) {
      if (p >= START) start = t;
      continue;
    }
    if (p >= STOP) quietSince = -1;
    else if (quietSince < 0) quietSince = t;
    else if (t + step - quietSince >= SILENCE) {
      raw.push({ start, end: quietSince });
      start = -1;
      quietSince = -1;
    }
  }
  if (start >= 0) raw.push({ start, end: quietSince >= 0 ? quietSince : Math.min(duration, scores.length * step) });
  const kept = raw.filter((s) => s.end - s.start >= MIN_SPEECH);
  const padded: Segment[] = [];
  for (const s of kept) {
    const seg = { start: Math.max(0, s.start - PAD), end: Math.min(duration, s.end + PAD) };
    const last = padded.at(-1);
    if (last && seg.start <= last.end) last.end = Math.max(last.end, seg.end);
    else padded.push(seg);
  }
  return padded.flatMap((s) => split(s, scores, step));
}

/** A segment longer than MAX in pieces, each cut where the score is lowest in the SPLIT_SPAN before MAX. */
function split(s: Segment, scores: Float32Array, step: number): Segment[] {
  const out: Segment[] = [];
  let from = s.start;
  while (s.end - from > MAX) {
    const lo = Math.ceil((from + MAX - SPLIT_SPAN) / step);
    const hi = Math.min(scores.length - 1, Math.floor((from + MAX) / step));
    let cut = hi;
    for (let w = lo; w <= hi && w < scores.length; w++) if (scores[w]! < scores[cut]!) cut = w;
    const at = cut * step;
    out.push({ start: from, end: at });
    from = at;
  }
  out.push({ start: from, end: s.end });
  return out;
}
