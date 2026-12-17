// A track composition's videos name their track in the TSX the engine draws (issue #1534): a real-time preview holds a
// track's picture while the clip cut to on it is not decoded yet (engine/src/lib.rs Painter, media::Media::set_real_time).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';

const REPO = path.join(import.meta.dirname, '..');

test('a track composition writes each video with its track, a layer composition with none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-track-'));
  try {
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'tracks' }));
    fs.mkdirSync(path.join(dir, 'compositions'));
    const meta = { width: 320, height: 180, fps: 30 };
    const video = (id: string, start: number, end: number, track?: string) => ({
      id,
      type: 'video',
      ...(track ? { track } : {}),
      start,
      end,
      props: { src: '/media/clip.mp4', x: 160, y: 90, w: 320, h: 180 },
    });
    fs.writeFileSync(
      path.join(dir, 'compositions', 'reel.json'),
      JSON.stringify({ version: 2, meta, timeline: 'tracks', tracks: [{ id: 'v1' }], elements: [video('a', 0, 1, 'v1'), video('b', 1, 2, 'v1')] }),
    );
    fs.writeFileSync(path.join(dir, 'compositions', 'lay.json'), JSON.stringify({ version: 2, meta, elements: [video('a', 0, 1), video('b', 1, 2)] }));
    for (const [name, track] of [
      ['reel', '"v1"'],
      ['lay', null],
    ] as const) {
      const out = path.join(dir, 'out', name);
      const r = spawnSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), dir, name, '--out', out], { cwd: REPO, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const videos: TsxEl[] = [];
      const walk = (els: TsxEl[]) => els.forEach((e) => (e.tag === 'Video' ? videos.push(e) : walk(e.children)));
      walk(parseTsx(fs.readFileSync(path.join(out, `${name}.tsx`), 'utf8')).root);
      assert.equal(videos.length, 2);
      for (const v of videos) assert.equal(v.attrs.track, track ?? undefined, v.id);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
