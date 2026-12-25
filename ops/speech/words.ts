// The model's word pieces made into words with times (#1871). A piece that begins with `▁` begins a word, and one that
// does not continues the word before it (English, Korean, numbers). Chinese and Japanese are written without spaces, so
// there every Han, kana or full-width character is a word of its own, its time spread evenly between its piece's
// start and the next piece's. Punctuation joins the word before it. A word ends where the next one starts, or at the
// end of its speech segment; the model gives starts only (sense-voice.ts).
import type { SpeechSegment, TranscriptWord } from '../../core/transcript.ts';
import type { Heard } from './sense-voice.ts';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u30fc\uff00-\uffef]/u;
const PUNCT = /^[\p{P}\p{S}]+$/u;

/** A run of the piece: either one CJK character or a run of anything else. */
const runs = (s: string) => s.match(new RegExp(`${CJK.source}|(?:(?!${CJK.source}).)+`, 'gu')) ?? [];

/** The words of one segment's pieces, whose times are seconds from the segment's start. */
export function wordsOf(pieces: Heard[], seg: SpeechSegment): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  /** whether the last word may still grow (a word begun with ▁, or a run of non-CJK text) */
  let open = false;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    const start = Math.min(seg.end, seg.start + p.t);
    const next = i + 1 < pieces.length ? Math.min(seg.end, seg.start + pieces[i + 1]!.t) : seg.end;
    let text = p.text;
    const begins = text.startsWith('▁');
    if (begins) text = text.slice(1);
    if (!text) {
      open = false;
      continue;
    }
    if (PUNCT.test(text) && !CJK.test(text)) {
      const last = out.at(-1);
      if (last) last.text += text;
      // a mark inside a word leaves it open: It's is `▁It`, `'`, `s`, and 3.5 is `▁3`, `.`, `5` (#2725)
      open &&= !begins;
      continue;
    }
    const parts = runs(text);
    const each = (next - start) / Math.max(1, parts.filter((r) => CJK.test(r) && !PUNCT.test(r)).length);
    let t = start;
    parts.forEach((r, k) => {
      const cjk = CJK.test(r);
      const last = out.at(-1);
      if (cjk && PUNCT.test(r)) {
        if (last) last.text += r;
        open = false;
        return;
      }
      if (!cjk && k === 0 && !begins && open && last) {
        last.text += r;
        return;
      }
      out.push({ text: r, start: t, end: t });
      if (cjk) t += each;
      open = !cjk;
    });
  }
  for (let i = 0; i < out.length; i++) out[i]!.end = i + 1 < out.length ? Math.max(out[i]!.start, out[i + 1]!.start) : seg.end;
  return out;
}
