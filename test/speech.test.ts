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
import { SPEECH_FILES, SPEECH_MODEL, speechBytesMissing, speechDir, speechFile } from '../ops/speech/files.ts';
import { RATE, fbank } from '../ops/speech/fbank.ts';
import { segmentsOf } from '../ops/speech/vad.ts';
import { faintOnly, leveled } from '../ops/speech/level.ts';
import { wordsOf } from '../ops/speech/words.ts';
import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import { RUN_VERSION, Stretches, transcribeFile, type TranscribeRun } from '../ops/speech/transcribe.ts';
import { Crew, type CrewAsk } from '../ops/speech/crew.ts';
import { forgetRun, keeper, readRun, runFile } from '../ops/speech/runs.ts';
import { ctcPath, type Recogniser } from '../ops/speech/sense-voice.ts';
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

test('segments read several at once give the same transcript, and the same runs to pick up, as read in turn', async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR!, 'speech-order-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // 24 s whose every sample says when it is, so a reader that only has the sound knows the stretch it was given
  const seconds = 24;
  const pcm = Int16Array.from({ length: seconds * RATE }, (_, i) => Math.floor(i / 16));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.byteLength, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.byteLength, 40);
  const wav = path.join(dir, 'ramp.wav');
  fs.writeFileSync(wav, Buffer.concat([head, Buffer.from(pcm.buffer)]));
  // segments 0.1 s apart, so a word in one's margin moves where the next is read from
  const spans = () => Array.from({ length: 12 }, (_, i) => ({ start: i * 2, end: i * 2 + 1.9 }));
  const read = async (size: number) => {
    let busy = 0;
    let most = 0;
    let calls = 0;
    const recogniser: Recogniser = {
      size,
      async recognise(samples) {
        const n = calls++;
        most = Math.max(most, ++busy);
        await new Promise((r) => setTimeout(r, ((n * 7) % 5) * 4));
        busy--;
        const from = Math.round(samples[0]! * 32768) / 1000;
        const length = samples.length / RATE;
        // every third stretch ends in a word heard within its margin
        const late = Math.floor(from / 2) % 3 === 0 ? [{ text: '▁late', t: length - 0.04 }] : [];
        return { lang: 'en', tokens: [{ text: `▁${from.toFixed(2)}`, t: 0.1 }, { text: `▁${length.toFixed(2)}`, t: 1 }, ...late] };
      },
      release: async () => {},
    };
    const runs: string[] = [];
    const resume: TranscribeRun = {
      version: RUN_VERSION,
      by: SPEECH_MODEL,
      asked: 'auto',
      duration: seconds,
      segments: spans(),
      quiet: [{ start: 5, end: 7 }],
      read: 0,
      words: [],
      langs: [],
    };
    const said = await transcribeFile(wav, { recogniser, resume, kept: (r) => runs.push(JSON.stringify(r)) });
    return { said, runs, most, calls };
  };
  const inTurn = await read(1);
  const together = await read(3);
  assert.equal(inTurn.most, 1);
  assert.ok(together.most > 1);
  assert.ok(together.calls > 12, 'a stretch whose start moved is read again');
  assert.equal(inTurn.calls, 12);
  assert.deepEqual(together.said, inTurn.said);
  assert.deepEqual(together.runs, inTurn.runs);
  assert.deepEqual(inTurn.said.quiet, [{ start: 5, end: 7 }], 'where speech is too quiet, found before it stopped, is still said');
});

/** A stand-in for a speech worker: it is ready when told, and answers when told. */
class FakeWorker extends EventEmitter {
  asked: CrewAsk[] = [];
  ended = false;
  postMessage(a: CrewAsk) {
    this.asked.push(a);
  }
  async terminate() {
    this.ended = true;
    return 1;
  }
  ready = () => this.emit('message', { ready: true });
  answer = (text: string) => this.emit('message', { heard: { lang: 'en', tokens: [{ text, t: 0 }] } });
}

test('a reader leaves between two segments, and one that fails gives its segment to another', async () => {
  const workers: FakeWorker[] = [];
  let left = 0;
  const crew = new Crew(
    () => {
      const w = new FakeWorker();
      workers.push(w);
      return w as unknown as Worker;
    },
    () => left++,
  );
  const text = async (n: number) => (await crew.recognise(new Float32Array(n))).tokens[0]!.text;
  workers[0]!.ready();
  crew.resize(2);
  const heard = [text(1), text(2), text(3)];
  assert.equal(workers[0]!.asked.length, 1);
  workers[1]!.ready();
  assert.equal(workers[1]!.asked.length, 1);
  // asked to be one again: the first to finish goes, and only then
  crew.resize(1);
  assert.ok(!workers[0]!.ended && !workers[1]!.ended);
  workers[1]!.answer('two');
  assert.ok(workers[1]!.ended);
  workers[0]!.answer('one');
  workers[0]!.answer('three');
  assert.deepEqual(await Promise.all(heard), ['one', 'two', 'three']);
  assert.equal(left, 1);

  crew.resize(2);
  workers[2]!.ready();
  const more = [text(4), text(5)];
  workers[2]!.emit('error', new Error('out of memory'));
  assert.equal(crew.size, 1);
  workers[0]!.answer('four');
  assert.equal(workers[0]!.asked.at(-1)!.samples.length, 5);
  workers[0]!.answer('five');
  assert.deepEqual(await Promise.all(more), ['four', 'five']);
  // the last one failing fails what waits, with its reason; the next file starts another
  const lost = text(6);
  workers[0]!.emit('error', new Error('no model'));
  await assert.rejects(lost, /no model/);
  const again = text(7);
  workers[3]!.ready();
  workers[3]!.answer('seven');
  assert.equal(await again, 'seven');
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
    quiet: [{ start: 6, end: 8 }],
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

test('a mark inside a word or a number does not end it, and the word after a mark begins at its own time', () => {
  const pieces = ['▁It', "'", 's', '▁3', '.', '5', ',', '▁no', '.', '你', "'", 's'].map((text, i) => ({ text, t: i / 10 }));
  const words = wordsOf(pieces, { start: 0, end: 2 });
  assert.deepEqual(
    words.map((w) => w.text),
    ["It's", '3.5,', 'no.', "你'", 's'],
  );
  assert.deepEqual(
    words.map((w) => w.start),
    [0, 0.3, 0.7, 0.9, 1.1],
  );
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

test('transcribe with download: false says how much the model is, and writes nothing', async (t) => {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'talk.wav'), 'RIFF');
  const ctx = { ...createContext(dir), surface: 'cli' as const };
  const missing = await speechBytesMissing();
  assert.ok(missing > 200e6, 'the model alone is over 200 MB');
  await assert.rejects(registry.run('transcribe', { media: 'media/talk.wav', download: false }, ctx), (e: Error) => {
    assert.match(e.message, new RegExp(`${Math.round(missing / 1e6)} MB`));
    assert.match(e.message, /download: false/);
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

test('quiet speech is raised and loud speech left as it is, the same however the sound is read, with nothing moved in time (#2444)', async () => {
  // 2 s of a tone at −46 dBFS between silences, then, well apart, 2 s at −6 dBFS
  const tone = (s: number, amp: number) => Float32Array.from({ length: s * RATE }, (_, i) => amp * Math.sin(i / 7));
  const silence = (s: number) => new Float32Array(s * RATE);
  const parts = [silence(1), tone(2, 0.005), silence(6), tone(2, 0.5), silence(1)];
  const whole = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (whole.set(p, at), at + p.length), 0);
  const read = async (size: number) => {
    async function* sound() {
      for (let at = 0; at < whole.length; at += size) yield whole.slice(at, at + size);
    }
    const out: number[] = [];
    for await (const c of leveled(sound(), RATE)) out.push(...c);
    return Float32Array.from(out);
  };
  const a = await read(3001);
  assert.deepEqual(await read(16_000), a, 'the passes read it in different chunks and hear the same sound');
  assert.equal(a.length, whole.length);
  const peak = (x: Float32Array, from: number, to: number) => x.subarray(from * RATE, to * RATE).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak(a, 1, 3) > 10 * peak(whole, 1, 3), 'the quiet tone is raised');
  assert.ok(peak(a, 1, 3) < 0.5, 'and stays below the loud one');
  assert.deepEqual(a.subarray(9.5 * RATE, 11 * RATE), whole.subarray(9.5 * RATE, 11 * RATE), 'the loud tone is as it was');
  assert.ok(peak(a, 0, 1) === 0 && peak(a, 3.1, 9) === 0, 'silence stays silent');
  // scaled, never shifted or flipped: each raised sample has its own sign and is the original times a smooth gain
  for (let i = RATE; i < 3 * RATE; i++) if (whole[i] !== 0) assert.ok(a[i]! / whole[i]! >= 1);
});

test('sound too quiet to be written down well is told of, and it alone is raised to be asked whether someone speaks (#1871)', async () => {
  const tone = (s: number, amp: number) => Float32Array.from({ length: s * RATE }, (_, i) => amp * Math.sin(i / 7));
  const joined = (...parts: Float32Array[]) => {
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
    return all;
  };
  async function* read(x: Float32Array) {
    for (let at = 0; at < x.length; at += 3001) yield x.slice(at, at + 3001);
  }
  const all = async (sound: AsyncIterable<Float32Array>) => {
    const out: Float32Array[] = [];
    for await (const c of sound) out.push(c);
    return joined(...out);
  };
  const told = async (x: Float32Array) => {
    let faint = false;
    await all(leveled(read(x), RATE, () => (faint = true)));
    return faint;
  };
  const silence = new Float32Array(6 * RATE);
  // −66 dBFS, well apart from a tone at −46 dBFS, which the gain brings to a level the models hear
  const quiet = tone(3, 0.0005);
  const heard = tone(3, 0.005);
  assert.equal(await told(joined(heard, silence)), false);
  const sound = joined(heard, silence, quiet, silence);
  assert.equal(await told(sound), true);
  const raised = await all(faintOnly(read(sound), RATE));
  assert.equal(raised.length, sound.length, 'nothing moves in time');
  const peak = (from: number, to: number) => raised.subarray(from * RATE, to * RATE).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.equal(peak(1, 8), 0, 'what is heard already is left out');
  assert.ok(peak(9.5, 11.5) > 20 * 0.0005);
});

test('whatever the sound, only its parts with nothing louder than a whisper within 2 s are raised for that, however it is read (seeded monkey, #1871)', async () => {
  let seed = 1871;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const LEVELS = [0, 0.0001, 0.0005, 0.0009, 0.002, 0.02, 0.5];
  const stretch = () => {
    const amp = LEVELS[Math.floor(random() * LEVELS.length)]!;
    return Array.from({ length: Math.ceil(random() * 6 * RATE) }, () => amp);
  };
  for (let round = 0; round < 40; round++) {
    // stretches of a level each, a square wave so that every sample is at its peak
    const amps: number[] = [];
    while (amps.length < 20 * RATE) amps.push(...stretch());
    const sound = Float32Array.from(amps, (a, i) => (i % 40 < 20 ? a : -a));
    const size = 1 + Math.floor(random() * 40_000);
    async function* read() {
      for (let at = 0; at < sound.length; at += size) yield sound.slice(at, at + size);
    }
    const raised = new Float32Array(sound.length);
    let at = 0;
    for await (const c of faintOnly(read(), RATE)) {
      raised.set(c, at);
      at += c.length;
    }
    let told = false;
    let given = 0;
    for await (const c of leveled(read(), RATE, () => (told = true))) given += c.length;
    assert.deepEqual([at, given], [sound.length, sound.length]);
    let any = false;
    for (let s = RATE; s < sound.length; s += 997) {
      const near = (seconds: number) => {
        let most = 0;
        for (let i = Math.max(0, Math.round(s - seconds * RATE)); i < Math.min(sound.length, s + seconds * RATE); i += 100) most = Math.max(most, amps[i]!);
        return most;
      };
      // a block's width either side of 2 s belongs to neither
      if (near(1.9) > 0.001) assert.ok(raised[s] === 0, `round ${round}: ${s} is near louder sound`);
      else if (near(2.1) < 0.001 && amps[s]! > 0) {
        any = true;
        assert.ok(raised[s]! / sound[s]! > 32, `round ${round}: ${s} is raised`);
      }
    }
    if (any) assert.ok(told, `round ${round}: and told of`);
  }
});
