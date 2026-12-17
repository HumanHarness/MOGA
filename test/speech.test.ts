// Speech to text on the person's own device (#1871, docs/decisions/media.md §7): the parts that turn the models'
// numbers into a transcript. The models themselves are checked against sherpa-onnx by hand, not here: they are 240 MB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATE, fbank } from '../ops/speech/fbank.ts';
import { segmentsOf } from '../ops/speech/vad.ts';
import { wordsOf } from '../ops/speech/words.ts';
import { ctcPath } from '../ops/speech/sense-voice.ts';
import { parseTranscript, TRANSCRIPT_VERSION } from '../core/transcript.ts';

const STEP = 512 / RATE;
/** VAD scores, one per window, from runs of [seconds, score] */
const scores = (runs: [number, number][]) => Float32Array.from(runs.flatMap(([s, p]) => Array<number>(Math.round(s / STEP)).fill(p)));
const total = (runs: [number, number][]) => runs.reduce((t, [s]) => t + s, 0);

test('two stretches of speech apart by a pause become two segments in order, each around its speech', () => {
  const runs: [number, number][] = [
    [1, 0.05],
    [2, 0.9],
    [1.5, 0.05],
    [2, 0.9],
    [1, 0.05],
  ];
  const segs = segmentsOf(scores(runs), total(runs));
  assert.equal(segs.length, 2);
  assert.ok(segs[0]!.end < segs[1]!.start);
  assert.ok(segs[0]!.start <= 1 && segs[0]!.end >= 3);
  assert.ok(segs[1]!.start <= 4.5 && segs[1]!.end >= 6.5);
});

test('a breath inside speech does not cut it, and a click alone is not speech', () => {
  const runs: [number, number][] = [
    [1, 0.05],
    [2, 0.9],
    [0.1, 0.1],
    [2, 0.9],
    [2, 0.05],
    [0.064, 0.9],
    [2, 0.05],
  ];
  const segs = segmentsOf(scores(runs), total(runs));
  assert.equal(segs.length, 1);
  assert.ok(segs[0]!.end < 6);
});

test('a long stretch of speech is cut into contiguous pieces the model can hear whole, at its quietest moment', () => {
  const runs: [number, number][] = [[50, 0.9]];
  const s = scores(runs);
  const dip = Math.round(25 / STEP);
  s[dip] = 0.4;
  const segs = segmentsOf(s, total(runs));
  assert.ok(segs.length > 1);
  for (let i = 1; i < segs.length; i++) assert.equal(segs[i]!.start, segs[i - 1]!.end);
  assert.ok(Math.abs(segs[0]!.end - dip * STEP) < 1e-9);
  assert.ok(segs.at(-1)!.end >= 50 - STEP);
});

test('Chinese and Japanese become one word per character, in time order inside their segment, with punctuation on the word before', () => {
  const seg = { start: 10, end: 11.5 };
  const words = wordsOf(
    [
      { text: '▁开饭', t: 0 },
      { text: '时间', t: 0.36 },
      { text: '。', t: 0.9 },
      { text: 'です', t: 1 },
    ],
    seg,
  );
  assert.deepEqual(
    words.map((w) => w.text),
    ['开', '饭', '时', '间。', 'で', 'す'],
  );
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    assert.ok(w.start >= seg.start && w.end <= seg.end && w.start <= w.end);
    if (i > 0) assert.ok(w.start > words[i - 1]!.start);
  }
});

test('word pieces join until a piece begins a new word, and the last word ends with its segment', () => {
  const seg = { start: 2, end: 4 };
  const words = wordsOf(
    [
      { text: '▁hel', t: 0 },
      { text: 'lo', t: 0.2 },
      { text: ',', t: 0.3 },
      { text: '▁world', t: 0.6 },
    ],
    seg,
  );
  assert.deepEqual(
    words.map((w) => w.text),
    ['hello,', 'world'],
  );
  assert.ok(words[0]!.end <= words[1]!.start);
  assert.equal(words[1]!.end, seg.end);
});

test('the model hears a repeated token once, and the same token again after a blank', () => {
  // rows of [blank, a, b] scores: a a blank a b b
  const rows = [
    [0, 1, 0],
    [0, 1, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, 1],
  ];
  const path = ctcPath(Float32Array.from(rows.flat()), rows.length, 3);
  assert.deepEqual(
    path.map((p) => p.id),
    [1, 1, 2],
  );
  assert.ok(path[0]!.row < path[1]!.row && path[1]!.row < path[2]!.row);
});

test('a higher tone lifts a higher mel band', () => {
  const peak = (hz: number) => {
    const fb = fbank(Float32Array.from({ length: RATE / 2 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / RATE)));
    const dim = fb.data.length / fb.frames;
    const mid = Math.floor(fb.frames / 2) * dim;
    let best = 0;
    for (let b = 1; b < dim; b++) if (fb.data[mid + b]! > fb.data[mid + best]!) best = b;
    return best;
  };
  assert.ok(peak(300) < peak(1000) && peak(1000) < peak(4000));
});

test('a transcript whose words are out of time order is refused', () => {
  const t = { version: TRANSCRIPT_VERSION, media: 'm', hash: 'h', lang: 'zh', by: 'x', made: 'now', duration: 3, segments: [{ start: 0, end: 3 }] };
  assert.doesNotThrow(() =>
    parseTranscript({
      ...t,
      words: [
        { text: 'a', start: 0, end: 1 },
        { text: 'b', start: 1, end: 2 },
      ],
    }),
  );
  assert.throws(() =>
    parseTranscript({
      ...t,
      words: [
        { text: 'b', start: 1, end: 2 },
        { text: 'a', start: 0, end: 1 },
      ],
    }),
  );
});
