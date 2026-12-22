// add_captions (ops/registry/captions.ts): what a cut recording still says, as ordinary texts on a track of their own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parseTsx } from '../ops/tsx-parse.ts';
import { lanes } from '../core/tsx-tracks.ts';
import { transcriptPath } from '../core/transcript.ts';
import { idOf } from '../ops/media-ids.ts';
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
  const write = () => {
    const f = path.join(p.dir, transcriptPath(id));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ version: 1, media: id, hash: '', duration: 8, lang: 'en', by: 'test', made: '', segments: [], words }));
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

test('two people talking at once get a track each, the second above the first', async () => {
  const p = spoken();
  p.write();
  // the voice and the music both play the recording from its start; the second clip plays it from 3 s
  const r = await p.run('add_captions', {});
  assert.equal(r.tracks.length, 2);
  const y = [...p.read().matchAll(/id="caption[^"]*"[^>]*?\sy=\{([\d.]+)\}/g)].map((m) => Number(m[1]));
  assert.ok(new Set(y).size === 2, String(y));
});
