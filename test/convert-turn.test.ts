// A scene that turns in or out (cube, flip) keeps one eye while it lies flat. Written as keys from 0 (no perspective) to
// an eye, a key's time, rounded to a microsecond, let the frame before the turn fall just after its key: an eye a
// fraction of a pixel away, and a torn picture. And a face of the box the viewer still sees from inside is hidden.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseTsx } from '../ops/tsx-parse.ts';

const REPO = path.join(import.meta.dirname, '..');
const FPS = 60;

/** An attribute of the scene's look, as a function of the scene's own time (its keys are straight lines). */
function track(src: string, scene: string, name: string, none: number): (t: number) => number {
  const from = src.indexOf(`id="${scene}-look"`);
  assert.ok(from > 0, scene);
  const v = new RegExp(`\\s${name}=\\{(.*)\\}`).exec(src.slice(from).split(/\/?>\n/)[0]!)?.[1];
  if (v === undefined) return () => none;
  if (!v.startsWith('[')) return () => Number(v);
  const keys = [...v.matchAll(/at: ([-\d.]+), value: ([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  assert.ok(keys.length > 1, v);
  return (t) => {
    const i = keys.findIndex(([at]) => at > t);
    if (i === 0) return keys[0]![1];
    if (i < 0) return keys.at(-1)![1];
    const [a, b] = [keys[i - 1]!, keys[i]!];
    return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
  };
}

test('a scene that turns has a whole eye on every frame, and a box face seen from inside is hidden', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-turn-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const scene = (id: string, k: number, type?: string) => ({
    id,
    type: 'composition',
    start: k * 2.4,
    end: (k + 1) * 2.4,
    background: '#ffffff',
    ...(type ? { transition: { type, dur: 0.9 } } : {}),
    elements: [{ id: `${id}-box`, type: 'shape', props: { x: 960, y: 540, w: 200, h: 200, fill: '#336699' } }],
  });
  const film = {
    version: 2,
    meta: { title: 'Turns', width: 1920, height: 1080, fps: FPS, background: '#000000' },
    elements: [scene('a', 0), scene('b', 1), scene('c', 2, 'cube'), scene('d', 3, 'flip'), scene('e', 4, 'clock')],
  };
  fs.mkdirSync(path.join(tmp, 'compositions'));
  fs.writeFileSync(path.join(tmp, 'moga.json'), JSON.stringify({ name: 'turns', lang: 'en' }));
  fs.writeFileSync(path.join(tmp, 'compositions/film.json'), JSON.stringify(film));
  const out = path.join(tmp, 'out');
  execFileSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), tmp, 'film', '--out', out, '--live-components'], { cwd: REPO, stdio: 'pipe' });
  const src = fs.readFileSync(path.join(out, 'film.tsx'), 'utf8');

  for (const [id, k] of [
    ['b', 1],
    ['c', 2],
    ['d', 3],
  ] as const) {
    const eye = track(src, id, 'perspective', 0);
    // the frame's own time, not the key's rounded one: what the engine asks for
    for (let n = Math.round(k * 2.4 * FPS); n < (k + 1) * 2.4 * FPS; n++) {
      const p = eye(n / FPS - k * 2.4);
      assert.ok(p > 1920, `scene ${id}, frame ${n}: an eye ${p} px away`);
    }
  }
  // a scene at rest between its turns is flat: it does not creep towards the next one
  const turn = track(src, 'c', 'rotateY', 0);
  assert.equal(turn(1.5), 0);
  // the next face comes in at 90 degrees, its back to the viewer, and is shown once it faces them
  const shown = track(src, 'c', 'opacity', 1);
  assert.equal(shown(0), 0);
  assert.equal(shown(0.9), 1);
  // a clock's hand is a straight edge: the wedge is a line as wide as the ring is, and round ends would bulge past it
  const hand = [...parseTsx(src).root].flatMap(function all(e): (typeof e)[] {
    return [e, ...e.children.flatMap(all)];
  });
  assert.equal(hand.find((e) => e.id === 'hand')?.attrs.lineCap, '"butt"');
});
