// A track composition converted to TSX (engine/convert-core.ts): its tracks become <Track>s and every switch and lock
// stays (issue #1845), drawing what the JSON did; and its videos name their track (issue #1534), as a real-time preview
// holds a track's picture while the clip cut to on it is not decoded yet (engine/src/lib.rs Painter).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { layerLive } from '../core/compiled-layers.ts';
import { Project } from '../ops/project.ts';
import { compileTsx, tsxBoxesAt } from '../ops/tsx-compile.ts';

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

/** A project with one composition, converted by engine/convert.ts: the TSX it writes, and where it is. */
function converted(doc: Record<string, unknown>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-switches-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'switches' }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'compositions', 'reel.json'), JSON.stringify(doc));
  const out = path.join(dir, 'out');
  const r = spawnSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), dir, 'reel', '--out', path.join(out, 'compositions')], {
    cwd: REPO,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return { dir, out, text: fs.readFileSync(path.join(out, 'compositions', 'reel.tsx'), 'utf8') };
}

const TIMES = [0.1, 0.6, 1.1, 1.6];

/** What the JSON document draws at each time, in drawing order: core's compile, switches applied. */
function drawnInJson(dir: string) {
  const compiled = new Project(dir).compiled({ composition: 'reel' });
  const root = compiled.groups.find((g) => g.parent === null)!;
  return TIMES.map((t) => root.layers.filter((l) => layerLive(l, root, t)).map((l) => l.id));
}

/** What the converted TSX draws at each time, in drawing order (the engine's compiler). */
async function drawnInTsx(out: string) {
  const at = await tsxBoxesAt(out, 'compositions/reel.tsx', TIMES);
  assert.ok('frames' in at, JSON.stringify(at));
  return at.frames.map((f) => f.map((b) => b.id));
}

const rect = (id: string, start: number, end: number, more: Record<string, unknown> = {}) => ({
  id,
  type: 'rect',
  start,
  end,
  ...more,
  props: { x: 40 + id.charCodeAt(0), y: 90, w: 40, h: 40, fill: '#f00' },
});

test("a track composition becomes <Track>s with the document's switches and locks, drawing what it did", async () => {
  const doc = {
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    timeline: 'tracks',
    tracks: [
      { id: 'main', name: '主片' },
      { id: 'over', off: true },
      { id: 'top', locked: true, sync: false },
      { id: 'music', muted: true },
    ],
    elements: [
      // written out of time order and out of track order: the tracks are written bottom first, each in time order
      rect('b', 1, 2, { track: 'main', name: '镜头 "二"' }),
      rect('t', 1, 2, { track: 'top', label: 'teal' }),
      rect('a', 0, 1, { track: 'main', locked: true }),
      rect('o', 0.5, 1.5, { track: 'over' }),
      rect('e', 0, 1, { track: 'top', off: true }),
      { id: 'm', type: 'audio', track: 'music', start: 0, end: 2, props: { src: '/media/music.mp3' } },
    ],
  };
  const { dir, out, text } = converted(doc);
  try {
    const summary = await compileTsx(out, 'compositions/reel.tsx');
    assert.deepEqual(
      summary.diagnostics.filter((d) => d.severity === 'error'),
      [],
    );
    const root = parseTsx(text).root[0];
    assert.equal(root.attrs.timeline, '"tracks"');
    const tracks = root.children.filter((el: TsxEl) => el.tag === 'Track');
    assert.deepEqual(
      tracks.map((t: TsxEl) => [t.id, t.children.map((ch) => ch.id)]),
      [
        ['main', ['a', 'b']],
        ['over', ['o']],
        ['top', ['e', 't']],
        ['music', ['m']],
      ],
    );
    const attrs = (el: TsxEl, ...ks: string[]) => Object.fromEntries(ks.filter((k) => el.attrs[k] !== undefined).map((k) => [k, el.attrs[k]]));
    const sw = ['off', 'solo', 'muted', 'locked', 'sync', 'label'];
    assert.deepEqual(
      tracks.map((t: TsxEl) => attrs(t, ...sw)),
      [{}, { off: '{true}' }, { locked: '{true}', sync: '{false}' }, { muted: '{true}' }],
    );
    const clip = (id: string) => tracks.flatMap((t: TsxEl) => t.children).find((ch: TsxEl) => ch.id === id)!;
    assert.deepEqual(attrs(clip('a'), ...sw), { locked: '{true}' });
    assert.deepEqual(attrs(clip('e'), ...sw), { off: '{true}' });
    assert.deepEqual(attrs(clip('t'), ...sw), { label: '"teal"' });
    // the names people gave them stay beside their ids, any text (tsx-format.md#ids)
    assert.deepEqual([tracks[0]!.attrs.displayName, clip('b').attrs.displayName], ['"主片"', '{"镜头 \\"二\\""}']);
    assert.deepEqual(await drawnInTsx(out), drawnInJson(dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a solo track still draws only itself once converted, and a layer composition keeps its switches', async () => {
  const solo = {
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    timeline: 'tracks',
    tracks: [{ id: 'main' }, { id: 'over', solo: true }],
    elements: [rect('a', 0, 2, { track: 'main' }), rect('o', 0, 1, { track: 'over' })],
  };
  const layered = {
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    elements: [rect('a', 0, 2, { off: true }), rect('b', 0, 2, { locked: true }), rect('c', 0.5, 1.5, { solo: true }), rect('d', 0, 2)],
  };
  for (const doc of [solo, layered]) {
    const { dir, out } = converted(doc);
    try {
      assert.deepEqual(await drawnInTsx(out), drawnInJson(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
