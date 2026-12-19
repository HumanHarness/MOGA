// SenseVoice-Small (#1871): one speech segment of 16 kHz sound in, its words out, each with the time it starts.
//
// The model is non-autoregressive with a CTC head: one pass gives a row of scores per 60 ms of sound. Its first four
// rows answer the four query slots the call fills (language, emotion, event, whether numbers and punctuation are
// written out); the rest, best token per row, with repeats folded and blanks dropped, is the text. A token's time is
// its first row's: CTC fires where a sound begins, so this is a start, and where a word ends is left to whoever reads
// it (the next word's start, or the end of the speech around it: transcribe.ts).
//
// The front end's settings (frame stacking, the mean and deviation each value is normalised by, the ids of the query
// tokens) are the model file's own metadata (onnx-meta.ts), so a new export of the model brings its own.
import type { InferenceSession } from 'onnxruntime-web';
import { fbank, rowSeconds, stack, type Stacking } from './fbank.ts';
import { onnxMetadata } from './onnx-meta.ts';
import { onnx, type Ort } from './runtime.ts';

/** Languages the model is asked for by name; `auto` lets it say. */
export const SPEECH_LANGUAGES = ['auto', 'zh', 'en', 'yue', 'ja', 'ko'] as const;
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number];

/** A token the model heard: its text (a word piece, `▁` where a word begins) and the second it starts. */
export type Heard = { text: string; t: number };

/** What the model heard in one segment: the language it named, and its tokens in order. */
export type Recognised = { lang: string; tokens: Heard[] };

const QUERIES = 4;
const BLANK = 0;

/** What reads segments: one loaded model, or several (crew.ts), `size` of them at once. */
export type Recogniser = {
  readonly size: number;
  recognise(samples: Float32Array, o?: { lang?: SpeechLanguage }): Promise<Recognised>;
  release(): Promise<void>;
};

export type SenseVoice = Omit<Recogniser, 'recognise'> & {
  /** Seconds of sound one row of scores stands for. */
  readonly row: number;
  recognise(samples: Float32Array, o?: { lang?: SpeechLanguage; itn?: boolean }): Promise<Recognised>;
};

const floats = (s: string | undefined, name: string) => {
  const v = Float32Array.from((s ?? '').split(',').filter(Boolean), Number);
  if (!v.length || v.some((x) => !Number.isFinite(x))) throw new Error(`speech model: its metadata has no ${name}`);
  return v;
};

const int = (meta: Record<string, string>, name: string) => {
  const v = Number(meta[name]);
  if (!Number.isInteger(v)) throw new Error(`speech model: its metadata has no ${name}`);
  return v;
};

/** The model's tokens file: `<piece> <id>` a line. */
export function readTokens(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const at = line.lastIndexOf(' ');
    if (at < 0) continue;
    const id = Number(line.slice(at + 1));
    if (Number.isInteger(id) && id >= 0) out[id] = line.slice(0, at);
  }
  return out;
}

/** Best token of each row, repeats folded and blanks dropped, each with the row it starts on. */
export function ctcPath(scores: Float32Array, rows: number, vocab: number, from = 0): { id: number; row: number }[] {
  const out: { id: number; row: number }[] = [];
  let prev = -1;
  for (let r = from; r < rows; r++) {
    let best = 0;
    let max = -Infinity;
    const at = r * vocab;
    for (let v = 0; v < vocab; v++) {
      const x = scores[at + v]!;
      if (x > max) {
        max = x;
        best = v;
      }
    }
    if (best !== prev && best !== BLANK) out.push({ id: best, row: r - from });
    prev = best;
  }
  return out;
}

/** Loads the model from its bytes and its tokens file's text. */
export async function loadSenseVoice(model: Uint8Array, tokensText: string, o: { ort?: Ort } = {}): Promise<SenseVoice> {
  const meta = onnxMetadata(model);
  if (meta.model_type !== 'sense_voice_ctc') throw new Error(`speech model: expected a SenseVoice CTC model, got ${meta.model_type ?? 'none'}`);
  const stacking: Stacking = {
    window: int(meta, 'lfr_window_size'),
    shift: int(meta, 'lfr_window_shift'),
    negMean: floats(meta.neg_mean, 'neg_mean'),
    invStd: floats(meta.inv_stddev, 'inv_stddev'),
  };
  if (meta.normalize_samples !== '0') throw new Error('speech model: only a model that reads 16-bit sample values is supported');
  const langId = (l: SpeechLanguage) => int(meta, `lang_${l}`);
  const itnId = (on: boolean) => int(meta, on ? 'with_itn' : 'without_itn');
  const tokens = readTokens(tokensText);
  const ort = o.ort ?? (await onnx());
  const session: InferenceSession = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  const row = rowSeconds(stacking);
  return {
    row,
    size: 1,
    async recognise(samples, { lang = 'auto', itn = true } = {}) {
      const x = stack(fbank(samples), stacking);
      if (x.rows === 0) return { lang: lang === 'auto' ? '' : lang, tokens: [] };
      const out = await session.run({
        x: new ort.Tensor('float32', x.data, [1, x.rows, x.dim]),
        x_length: new ort.Tensor('int32', Int32Array.from([x.rows]), [1]),
        language: new ort.Tensor('int32', Int32Array.from([langId(lang)]), [1]),
        text_norm: new ort.Tensor('int32', Int32Array.from([itnId(itn)]), [1]),
      });
      const logits = out.logits!;
      const [, rows, vocab] = logits.dims as [number, number, number];
      const scores = logits.data as Float32Array;
      const said = ctcPath(scores, rows, vocab, 0);
      const named = said.find((s) => s.row === 0);
      const code = named ? (tokens[named.id] ?? '').replace(/^<\|(.*)\|>$/, '$1') : '';
      const heard = ctcPath(scores, rows, vocab, QUERIES).map((s) => ({ text: tokens[s.id] ?? '', t: s.row * row }));
      logits.dispose();
      return { lang: lang === 'auto' ? code : lang, tokens: heard.filter((h) => h.text && !/^<\|.*\|>$/.test(h.text)) };
    },
    release: () => session.release(),
  };
}
