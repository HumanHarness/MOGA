// Music ducked under speech (docs/decisions/media.md#ducking): the gain core/duck.ts makes and lays over a volume, and
// duck_music writing it into a composition. Signals are made with ffmpeg.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { after, test } from 'node:test';
import { duckGain, duckedVolume, gainAt, loudSpans } from '../core/duck.ts';
import { findElement } from '../core/tsx-attr.ts';
import { valueAt, valueOf } from '../core/tsx-values.ts';
import { transcriptPath } from '../core/transcript.ts';
import { createContext } from '../ops/context.ts';
import { idOf } from '../ops/media-ids.ts';
import { registry } from '../ops/registry.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { tmpProject } from './helpers.ts';

const SHAPE = { by: -12, attack: 0.15, release: 0.4, hold: 0.3 };
const DOWN = 10 ** (-12 / 20);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);

test('music goes down before speech starts and comes back after it has stopped for the hold', () => {
  const g = duckGain([{ from: 2, to: 4 }], SHAPE);
  near(gainAt(g, 1.8), 1);
  near(gainAt(g, 2), DOWN);
  near(gainAt(g, 4.3), DOWN);
  near(gainAt(g, 4.5), (DOWN + 1) / 2);
  near(gainAt(g, 4.7), 1);
});

test('a pause shorter than a fall and rise stays down: the music does not pump', () => {
  const g = duckGain(
    [
      { from: 1, to: 2 },
      { from: 2.6, to: 3 },
    ],
    SHAPE,
  );
  assert.equal(g.length, 4);
  near(gainAt(g, 2.5), DOWN);
  const apart = duckGain(
    [
      { from: 1, to: 2 },
      { from: 4, to: 5 },
    ],
    SHAPE,
  );
  assert.equal(apart.length, 8);
  near(gainAt(apart, 3.2), 1);
});

test('the dip multiplies a keyed volume, so a fade under it is kept', () => {
  const g = duckGain([{ from: 5, to: 6 }], SHAPE);
  // a fade from 1 to 0 over the clip's 10 s, the clip on a clock that starts at film second 2
  const v = duckedVolume(
    [
      { at: 0, value: 1 },
      { at: 10, value: 0 },
    ],
    g,
    2,
    0,
    10,
  );
  assert.ok(Array.isArray(v));
  const at = (t: number) => {
    const s = v.find((k) => Math.abs(k.at - t) < 1e-3);
    assert.ok(s, `a key at ${t}`);
    return s.value as number;
  };
  near(at(3), 0.7 * DOWN); // speech at film 5 is the clip's 3
  near(at(0), 1);
  near(at(10), 0);
  // no key is left on a straight line
  assert.ok(v.length <= 2 + 4);
});

test('a still volume no dip reaches is left as it was', () => {
  assert.equal(duckedVolume(0.5, duckGain([{ from: 20, to: 21 }], SHAPE), 0, 0, 10), 0.5);
});

test('loud stretches join across short pauses and leave out clicks', () => {
  const w = 0.02;
  const levels = new Float32Array(200).fill(-60);
  levels.fill(-20, 10, 60); // 0.2–1.2 s
  levels.fill(-20, 70, 100); // after a 0.2 s pause
  levels.fill(-20, 150, 152); // a 40 ms click
  assert.deepEqual(loudSpans(levels, w, -40), [{ from: 0.2, to: 2 }]);
});

// duck_music on a composition: speech found from the voice's level or its transcript, the dip written into the music's
// volume, again from where it started, and taken away
const ctx = createContext(tmpProject());
after(() => ctx.renderer.close());
const dir = ctx.project.dir;
const run = (name: string, input: object) => registry.run(name, input, ctx) as Promise<any>;
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
const make = (expr: string, file: string) =>
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=48000:d=8`, path.join(dir, 'media', file)]);
// a tone from 2 s to 4 s and from 6 s to 7 s, silent between: someone speaking twice
make("'if(between(t,2,4)+between(t,6,7),0.5*sin(2*PI*300*t),0)'", 'voice.wav');
make("'0.3*sin(2*PI*500*t)'", 'music.wav');
const film = (music: string) => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={8}>
    <Audio id="voice" src="/media/voice.wav" />
    ${music}
  </Composition>
);
`;
const volume = (id = 'music') => {
  const f = findElement(readTsx(dir, 'compositions/film.tsx').tree, id);
  if ('why' in f) throw new Error(f.why);
  return { volume: f.el.attrs.volume, from: f.el.attrs.duckedFrom };
};
const level = (t: number, id = 'music') => {
  const v = valueOf(volume(id).volume ?? '{1}');
  if (v.kind === 'number') return v.n;
  assert.equal(v.kind, 'keys');
  return valueAt(v.stops, t);
};

test('music is ducked where the voice is loud, from where it started each time, and put back', async () => {
  await run('put_composition', { name: 'film', tsx: film('<Audio id="music" src="/media/music.wav" volume={0.8} />') });
  const said = await run('duck_music', { composition: 'film', voice: ['voice'] });
  assert.deepEqual(said.from, ['level']);
  assert.equal(said.speech, 2);
  near(level(1), 0.8);
  near(level(3), 0.8 * DOWN);
  near(level(5.1), 0.8); // between the two: down 4.3, back up 4.7, down again from 5.85
  near(level(6.5), 0.8 * DOWN);
  assert.equal(volume().from, '{0.8}');
  const once = volume().volume;
  await run('duck_music', { composition: 'film', voice: ['voice'] });
  assert.equal(volume().volume, once, 'ducking again does not dip the dip');
  await run('duck_music', { composition: 'film', voice: ['voice'], by: -6 });
  near(level(3), 0.8 * 10 ** (-6 / 20));
  await run('duck_music', { composition: 'film', off: true });
  assert.deepEqual(volume(), { volume: '{0.8}', from: undefined });
});

test('keys land on the clock the music is placed on, and a transcript says where speech is', async () => {
  await run('put_composition', { name: 'film', tsx: film('<Group id="g" start={1}><Audio id="music" src="/media/music.wav" /></Group>') });
  const id = idOf(dir, path.join(dir, 'media', 'voice.wav'))!;
  fs.mkdirSync(path.join(dir, 'transcripts'), { recursive: true });
  const transcript = { version: 1, media: id, hash: '', duration: 8, lang: 'en', by: 'test', made: '2026-01-01T00:00:00Z', words: [] };
  fs.writeFileSync(path.join(dir, transcriptPath(id)), JSON.stringify({ ...transcript, segments: [{ start: 2, end: 4 }] }));
  const said = await run('duck_music', { composition: 'film', voice: ['voice'] });
  assert.deepEqual(said.from, ['transcript']);
  // speech from film second 2 to 4 is the group's 1 to 3
  near(level(0.8), 1);
  near(level(1), DOWN);
  near(level(3.2), DOWN);
  near(level(4), 1);
  await assert.rejects(run('duck_music', { composition: 'film', voice: ['music'], music: ['music'] }), /both voice and music/);
});
