// A converted video plays its sound once, from the <Video> itself (issue #1897): the converter writes no <Audio> beside
// it, and the video's level (keyed too), fades and muting go on the <Video>, which the engine's sound track reads as it
// reads an <Audio>'s (engine/format/src/sounds.rs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { TsxEl } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';

const REPO = path.join(import.meta.dirname, '..');

test("a converted video's sound is its <Video>'s own, with its volume, fades and muting", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-sound-'));
  try {
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'sound' }));
    fs.mkdirSync(path.join(dir, 'compositions'));
    const picture = { src: '/media/clip.mp4', x: 160, y: 90, w: 320, h: 180 };
    const doc = {
      version: 2,
      meta: { width: 320, height: 180, fps: 30, duration: 4 },
      elements: [
        // keyed from silent to full over its first two seconds, faded in and out
        {
          id: 'loud',
          type: 'video',
          props: { ...picture, fadeIn: 0.5, fadeOut: 1 },
          anim: [{ prop: 'volume', at: 0, dur: 2, from: 0, to: 1, ease: 'linear' }],
        },
        { id: 'quiet', type: 'video', props: { ...picture, muted: true } },
        { id: 'music', type: 'audio', props: { src: '/media/music.mp3', volume: 0.5 } },
      ],
    };
    fs.writeFileSync(path.join(dir, 'compositions', 'reel.json'), JSON.stringify(doc));
    const out = path.join(dir, 'out');
    const r = spawnSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), dir, 'reel', '--out', path.join(out, 'compositions')], {
      cwd: REPO,
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    const tree = parseTsx(fs.readFileSync(path.join(out, 'compositions', 'reel.tsx'), 'utf8'));
    const all: TsxEl[] = [];
    const walk = (els: TsxEl[]) => els.forEach((e) => (all.push(e), walk(e.children)));
    walk(tree.root);
    // the one <Audio> is the audio element's: no video's sound is written apart from it
    assert.deepEqual(
      all.filter((e) => e.tag === 'Audio').map((e) => e.id),
      ['music'],
    );
    const video = (id: string) => all.find((e) => e.tag === 'Video' && e.id === id)!;
    assert.equal(video('quiet').attrs.muted, '{true}');
    assert.equal(video('loud').attrs.muted, undefined);
    assert.deepEqual([video('loud').attrs.fadeIn, video('loud').attrs.fadeOut], ['{0.5}', '{1}']);
    const summary = await compileTsx(out, 'compositions/reel.tsx');
    assert.deepEqual(
      summary.diagnostics.filter((d) => d.severity === 'error'),
      [],
    );
    // the engine reads the level rising as the JSON keyed it
    const volume = async (t: number) => {
      const ps = await tsxProps(out, 'compositions/reel.tsx', 'loud', t);
      assert.ok(Array.isArray(ps), JSON.stringify(ps));
      return Number(ps.find((p) => p.name === 'volume')?.value);
    };
    const [early, middle, late] = [await volume(0.2), await volume(1), await volume(3)];
    assert.ok(early < middle && middle < late, `${early} ${middle} ${late}`);
    assert.ok(Math.abs(middle - 0.5) < 0.05, String(middle));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
