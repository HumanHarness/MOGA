// add_captions (ops/registry/captions.ts): what a cut recording still says, as ordinary texts on a track of their own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parseTsx } from '../ops/tsx-parse.ts';
import { lanes } from '../core/tsx-tracks.ts';
import { valueOf } from '../core/tsx-values.ts';
import { transcriptPath } from '../core/transcript.ts';
import { idOf } from '../ops/media-ids.ts';
import { transcribedPaths } from '../ops/transcripts.ts';
import { project } from './tsx-cut-project.ts';

const WORDS = ['One', 'two.', 'Um', 'three', 'four.', 'Five', 'six.'];

/** The film of tsx-cut-project.ts, and its recording with a word each half second written down. */
function spoken() {
  const p = project();
  const media = path.join(p.dir, 'media', 'talk.mp4');
  if (!fs.existsSync(media)) {
    fs.mkdirSync(path.dirname(media), { recursive: true });
    fs.writeFileSync(media, 'a recording');
  }
  const id = idOf(p.dir, media)!;
  const words = WORDS.map((text, k) => ({ text, start: k / 2, end: (k + 1) / 2 }));
  const write = (more: object = {}) => {
    const f = path.join(p.dir, transcriptPath(id));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ version: 1, media: id, hash: '', duration: 8, lang: 'en', by: 'test', made: '', segments: [], words, ...more }));
  };
  const captions = (track = 'captions') => {
    const t = parseTsx(p.read());
    const els = t.root[0]!.children.find((c) => c.id === track)!.children;
    return lanes(t)
      .find((l) => l.id === track)!
      .clips.map((c) => [JSON.parse(els.find((e) => e.id === c.id)!.attrs.text!), c.from / 30, c.to / 30]);
  };
  return { ...p, write, captions };
}

test('a cut recording is captioned with the words still in it, at the times they are heard', async () => {
  const p = spoken();
  p.write();
  await p.run('cut', { clip: 'talk', ranges: [{ from: 1, to: 1.5 }] });
  const r = await p.run('add_captions', { from: 'voice' });
  assert.deepEqual(r.tracks, [{ track: 'captions', lines: 3 }]);
  assert.deepEqual(p.captions(), [
    ['One two.', 0, 1],
    ['three four.', 1, 2],
    ['Five six.', 2, 3.4],
  ]);
  assert.equal(lanes(parseTsx(p.read())).at(-1)!.id, 'captions', 'on top of every track');
});

test('captions made again after another cut keep the look given to them', async () => {
  const p = spoken();
  p.write();
  await p.run('add_captions', { from: 'voice' });
  await p.run('edit_elements', { elements: ['caption', 'caption-2', 'caption-3'].map((element) => ({ element, props: { color: '#ffee00' } })) });
  await p.run('cut', { clip: 'talk', ranges: [{ from: 0, to: 1.5 }] });
  await p.run('add_captions', { from: 'voice', into: 'captions' });
  assert.deepEqual(
    p.captions().map((c) => c[0]),
    ['three four.', 'Five six.'],
  );
  assert.equal(p.read().match(/#ffee00/g)!.length, 2);
  assert.equal(lanes(parseTsx(p.read())).filter((l) => l.id.startsWith('captions')).length, 1);
});

test('a file not written down yet is named, and the composition stays as it was', async () => {
  const p = spoken();
  const before = p.read();
  await assert.rejects(p.run('add_captions', { from: 'voice' }), /no transcript yet of media\/talk\.mp4: transcribe/);
  p.write();
  await assert.rejects(p.run('add_captions', { elements: ['t1'] }), /`t1` plays no sound/);
  assert.equal(p.read(), before);
});

test('captions say when a clip plays speech too quiet to be written down, and never that nothing is said', async () => {
  const p = spoken();
  p.write({ quiet: [{ start: 1, end: 1.5 }] });
  assert.deepEqual((await p.run('add_captions', { from: 'voice' })).too_quiet, ['media/talk.mp4']);
  // the quiet part cut out of the clip is no longer its captions' to miss
  await p.run('cut', { clip: 'talk', ranges: [{ from: 1, to: 1.5 }] });
  assert.equal((await p.run('add_captions', { from: 'voice', into: 'captions' })).too_quiet, undefined);
  p.write({ words: [], quiet: [{ start: 0, end: 1 }] });
  await assert.rejects(p.run('add_captions', { from: 'voice' }), /someone speaks .* too quietly .*media\/talk\.mp4/);
  p.write({ words: [] });
  await assert.rejects(p.run('add_captions', { from: 'voice' }), /nothing is said/);
});

test('two people talking at once get a track each, the second above the first', async () => {
  const p = spoken();
  p.write();
  // the voice and the music both play the recording from its start; the second clip plays it from 3 s
  const r = await p.run('add_captions', {});
  assert.equal(r.tracks.length, 2);
  const y = [...p.read().matchAll(/id="caption[^"]*"[^>]*?\sy=\{([\d.]+)\}/g)].map((m) => Number(m[1]));
  assert.ok(new Set(y).size === 2, String(y));
});

/** The film with a subtitle file of `name` in its media. */
function subtitled(name: string, text: string) {
  const p = spoken();
  const file = path.join(p.dir, 'media', name);
  fs.writeFileSync(file, text);
  const lines = (track = 'captions') => {
    const t = parseTsx(p.read());
    const els = t.root[0]!.children.find((c) => c.id === track)!.children;
    return lanes(t)
      .find((l) => l.id === track)!
      .clips.map((c) => [(valueOf(els.find((e) => e.id === c.id)!.attrs.text!) as { text: string }).text, c.from / 30, c.to / 30]);
  };
  return { ...p, lines };
}

const SRT = '1\n00:00:00,500 --> 00:00:01,500\nOne "two"\n\n2\n00:00:03,000 --> 00:00:04,000\n<i>Three</i>\nfour\n';

test('a subtitle file is placed as written, from the time asked, and its words read back as written', async () => {
  const p = subtitled('talk.srt', SRT);
  const r = await p.run('add_captions', { subtitles: 'media/talk.srt', at: 2 });
  assert.equal(r.format, 'srt');
  assert.deepEqual(p.lines(), [
    ['One "two"', 2.5, 3.5],
    ['Three\nfour', 5, 6],
  ]);
  assert.ok(
    r.left_out.some((w: string) => /italic/.test(w)),
    'the italic taken out is said',
  );
});

test("a subtitle file of a recording follows the recording's cut", async () => {
  const p = subtitled('talk.srt', SRT);
  // the second line (3 to 4 s of the file) is cut out of the voice, the first stays where it was
  await p.run('cut', { clip: 'talk', ranges: [{ from: 2.5, to: 4.5 }] });
  await p.run('add_captions', { subtitles: 'media/talk.srt', from: 'voice' });
  assert.deepEqual(p.lines(), [['One "two"', 0.5, 1.5]]);
});

test("an ASS file's lines over each other get a track each, and its look is said not to be read", async () => {
  const ass =
    '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
    'Dialogue: 0,0:00:01.00,0:00:03.00,Shout,A,0,0,0,,{\\pos(10,10)}Run\nDialogue: 0,0:00:02.00,0:00:04.00,Default,B,0,0,0,,Wait for me\n';
  const p = subtitled('talk.ass', ass);
  const r = await p.run('add_captions', { subtitles: 'media/talk.ass' });
  assert.equal(r.tracks.length, 2);
  assert.ok(r.left_out.some((w: string) => /look .* was not read/.test(w)));
});

test('a captions track written out as SRT reads back the same', async () => {
  const p = subtitled('talk.srt', SRT);
  await p.run('add_captions', { subtitles: 'media/talk.srt' });
  const r = await p.run('export_captions', { track: 'captions' });
  assert.equal(r.lines, 2);
  fs.copyFileSync(path.join(p.dir, r.out), path.join(p.dir, 'media', 'again.srt'));
  const before = p.read();
  await p.run('add_captions', { subtitles: 'media/again.srt', into: 'captions' });
  assert.equal(p.read(), before);
});

test('a file that is not subtitles is refused, and the composition stays as it was', async () => {
  const p = subtitled('talk.srt', SRT);
  const before = p.read();
  await assert.rejects(p.run('add_captions', { subtitles: 'media/talk.mp4' }), /not a subtitle file/);
  await assert.rejects(p.run('add_captions', { subtitles: 'media/talk.srt', at: 1, from: 'voice' }), /give one or the other/);
  assert.equal(p.read(), before);
});

test('a recording with a subtitle file beside it is captioned and read from that file, never transcribed', async () => {
  const p = subtitled('talk.srt', SRT);
  // the library counts it as written down
  assert.ok(transcribedPaths(p.dir).has('media/talk.mp4'));
  // what is said, with times, without a transcription job
  const said = await p.run('transcribe', { media: 'media/talk.mp4' });
  assert.equal(said.by, 'subtitles');
  assert.equal(said.file, 'media/talk.srt');
  const read = await p.run('transcript', { media: 'media/talk.mp4' });
  assert.deepEqual(read.words, [
    ['One "two"', 0.5, 1.5],
    ['Three\nfour', 3, 4],
  ]);
  // the captions follow the recording's cut, each line as the file writes it
  await p.run('cut', { clip: 'talk', ranges: [{ from: 2.5, to: 4.5 }] });
  await p.run('add_captions', { from: 'voice' });
  assert.deepEqual(p.lines(), [['One "two"', 0.5, 1.5]]);
});

test('an empty or unreadable subtitle file beside a recording counts as none, and a readable one next to it answers', async () => {
  const p = subtitled('talk.srt', '');
  fs.writeFileSync(path.join(p.dir, 'media', 'talk.zh.vtt'), Buffer.from([0xff, 0x00, 0xfe, 0x01, 0x7f]));
  // nothing to read: no lines, and captions ask for a transcription
  assert.equal(await p.run('transcript', { media: 'media/talk.mp4' }), null);
  await assert.rejects(p.run('add_captions', { from: 'voice' }), /no transcript yet/);
  // a readable one beside it answers instead
  fs.writeFileSync(path.join(p.dir, 'media', 'talk.en.srt'), SRT);
  const read = await p.run('transcript', { media: 'media/talk.mp4' });
  assert.equal(read.file, 'media/talk.en.srt');
});

test('an empty subtitle file beside a recording does not mark it as written down', () => {
  const p = subtitled('talk.srt', '');
  assert.ok(!transcribedPaths(p.dir).has('media/talk.mp4'));
});

test('marking what is written down in a large folder grows with the files, not with their square', () => {
  const p = project();
  const time = (n: number) => {
    const at = path.join(p.dir, 'media', `big${n}`);
    fs.mkdirSync(at, { recursive: true });
    for (let k = 0; k < n; k++) fs.writeFileSync(path.join(at, `clip${k}.mp4`), '');
    fs.writeFileSync(path.join(at, 'clip0.srt'), SRT);
    transcribedPaths(p.dir);
    const t0 = performance.now();
    const marked = transcribedPaths(p.dir);
    const t = performance.now() - t0;
    assert.ok(marked.has(`media/big${n}/clip0.mp4`) && !marked.has(`media/big${n}/clip1.mp4`));
    fs.rmSync(at, { recursive: true });
    return t;
  };
  const small = Math.min(time(1500), time(1500));
  const large = Math.min(time(6000), time(6000));
  // four times the files: well under the sixteen times a search per file would take
  assert.ok(large < small * 8 + 20, `${small.toFixed(1)} ms → ${large.toFixed(1)} ms`);
});
