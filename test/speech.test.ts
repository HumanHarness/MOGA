// Speech to text on the person's own device (#1871, docs/decisions/media.md §7): the parts that turn the models'
// numbers into a transcript. The models themselves are checked against sherpa-onnx by hand, not here: they are 240 MB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { SPEECH_FILES, speechBytesMissing, speechDir, speechFile } from '../ops/speech/files.ts';
import { RATE, fbank } from '../ops/speech/fbank.ts';
import { segmentsOf } from '../ops/speech/vad.ts';
import { wordsOf } from '../ops/speech/words.ts';
import { RUN_VERSION, Stretches, type TranscribeRun } from '../ops/speech/transcribe.ts';
import { forgetRun, keeper, readRun, runFile } from '../ops/speech/runs.ts';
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

test('stretches of a sound read as a stream are the samples the whole sound has there, holding one stretch at a time', async () => {
  const whole = Float32Array.from({ length: 100_000 }, (_, i) => i);
  let given = 0;
  let stopped = false;
  async function* sound() {
    try {
      for (let at = 0; at < whole.length; at += 3001) {
        given = Math.min(whole.length, at + 3001);
        yield whole.slice(at, given);
      }
    } finally {
      stopped = true;
    }
  }
  const s = new Stretches(sound());
  // two stretches that touch, then one far on (what lies between is never kept), then one past the end
  assert.deepEqual(await s.read(10, 5000), whole.slice(10, 5000));
  assert.ok(given < 9000, 'it reads only as far as the stretch asked for');
  assert.deepEqual(await s.read(4000, 7000), whole.slice(4000, 7000));
  s.drop(60_000);
  await assert.rejects(s.read(59_999, 60_100), /let go/);
  assert.deepEqual(await s.read(60_000, 61_000), whole.slice(60_000, 61_000));
  const held = (s as unknown as { length: number }).length;
  assert.ok(held < 10_000, `it holds about one stretch, not the sound (${held} samples)`);
  assert.deepEqual(await s.read(99_000, 120_000), whole.slice(99_000));
  assert.equal((await s.read(100_000, 100_500)).length, 0);
  await s.close();
  // a reader that stops before the end ends the stream (on the desktop: ffmpeg is killed)
  const early = new Stretches(sound());
  await early.read(0, 10);
  stopped = false;
  await early.close();
  assert.ok(stopped);
});

test('a run is kept whole now and then, read back as it was, and forgotten once it ends or is old (#2084)', async (t) => {
  const file = runFile('fingerprint', 'zh');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  const run = (read: number): TranscribeRun => ({
    version: RUN_VERSION,
    by: 'model',
    asked: 'zh',
    duration: 10,
    segments: [
      { start: 0, end: 2 },
      { start: 3, end: 5 },
    ],
    read,
    words: [{ text: '你', start: 0.1, end: 0.4 }],
    langs: [['zh', 2]],
  });
  const keep = keeper(file, 40);
  keep(run(1));
  assert.equal(readRun(file), undefined, 'not before its first interval');
  await new Promise((r) => setTimeout(r, 60));
  keep(run(1));
  keep(run(2));
  assert.deepEqual(readRun(file), run(1), 'at most once an interval');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), [path.basename(file)], 'no temporary file left beside it');
  // what cannot be a run is none
  for (const bad of ['{', JSON.stringify({ ...run(1), read: 3 }), JSON.stringify({ ...run(1), words: [{ text: 1 }] })]) {
    fs.writeFileSync(file, bad);
    assert.equal(readRun(file), undefined, bad.slice(0, 40));
  }
  // ending one sweeps the others nobody picked up for two weeks, and keeps a recent one
  const old = runFile('old', undefined);
  const recent = runFile('recent', undefined);
  for (const f of [old, recent]) fs.writeFileSync(f, '{}');
  const weeksAgo = new Date(Date.now() - 15 * 86_400_000);
  fs.utimesSync(old, weeksAgo, weeksAgo);
  forgetRun(file);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), [path.basename(recent)]);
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

test("the filter bank matches Kaldi's to a thousandth", () => {
  // speech-fbank-knf.json is kaldi-native-fbank's answer (as sherpa-onnx and FunASR compute it, the front end the model
  // was trained with) for this quarter of a second: two tones and a fixed hiss
  let s = 12345n;
  const x = Float32Array.from({ length: 4000 }, (_, i) => {
    s = (s * 1103515245n + 12345n) % 2n ** 31n;
    const t = i / RATE;
    return 0.3 * Math.sin(2 * Math.PI * 440 * t) + 0.2 * Math.sin(2 * Math.PI * 3100 * t) + (Number(s) / 2 ** 31 - 0.5) * 0.05;
  });
  const want = (JSON.parse(fs.readFileSync(new URL('speech-fbank-knf.json', import.meta.url), 'utf8')) as { frames: number[][] }).frames.flat();
  const got = fbank(x).data;
  assert.equal(got.length, want.length);
  const worst = want.reduce((w, v, i) => Math.max(w, Math.abs(got[i]! - v)), 0);
  assert.ok(worst < 1e-3, `${worst}`);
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

test('transcribe asks before downloading the model, says how much, and writes nothing', async (t) => {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'talk.wav'), 'RIFF');
  const ctx = { ...createContext(dir), surface: 'cli' as const };
  const missing = await speechBytesMissing();
  assert.ok(missing > 200e6, 'the model alone is over 200 MB');
  await assert.rejects(registry.run('transcribe', { media: 'media/talk.wav' }, ctx), (e: Error) => {
    assert.match(e.message, new RegExp(`${Math.round(missing / 1e6)} MB`));
    assert.match(e.message, /download: true/);
    return true;
  });
  assert.equal(fs.existsSync(path.join(dir, 'transcripts')), false);
  assert.equal(await speechBytesMissing(), missing);
});

test('a model file whose bytes are not the pinned ones is never kept', async (t) => {
  const server = http.createServer((_, res) => res.end('not a model')).listen(0);
  await new Promise((r) => server.once('listening', r));
  const keep = process.env.MOGA_SPEECH_MIRROR;
  t.after(() => {
    server.close();
    if (keep === undefined) delete process.env.MOGA_SPEECH_MIRROR;
    else process.env.MOGA_SPEECH_MIRROR = keep;
  });
  process.env.MOGA_SPEECH_MIRROR = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  const before = await speechBytesMissing();
  await assert.rejects(speechFile(SPEECH_FILES.tokens));
  assert.equal(await speechBytesMissing(), before);
  assert.equal(fs.existsSync(path.join(speechDir(), SPEECH_FILES.tokens.name)), false);
});
