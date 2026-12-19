// What `node scripts/test-kiko.ts --focus` checks outside the Studio (issue 2001): the composition it starts from (two
// cameras with an aperture, Kiko and the card at different depths), that focus edits never move a camera, and which part
// of the rendered frame is sharp with Kiko or the card in focus.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import type { Context } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import type { CameraPlan } from '../core/parent-space.ts';

/** The depth composition with both cameras' apertures open and the detail camera's distance keyed. */
export const focusSource = (depth: string) =>
  depth
    .replace('id="depth"', 'id="acceptance"')
    .replace('lens={1200} duration={1}', 'lens={1200} aperture={30} focusDistance={1200} duration={1}')
    .replace('lens={1170} start={2}', 'lens={1170} aperture={40} focusDistance={[{at:2,value:1060},{at:4,value:1000}]} start={2}');

const composition = 'acceptance';
type Focus = { camera: string; on: string | null; parked: string | null; px: number; filming: boolean };
const plan = async (ctx: Context, at: number) => (await registry.run('camera_rig', { composition, cuts: true, at }, ctx)) as CameraPlan & { focus: Focus[] };
/** Where each camera stands and looks at 0.5 s and 3 s: what a focus edit must never change. */
export const poses = (ctx: Context) => Promise.all([0.5, 3].map(async (at) => (await plan(ctx, at)).cameras.map((c) => c.world)));

/** Mean squared brightness step inside a box: high where edges are crisp, low where they are blurred. */
function sharpness(file: string, [x0, y0, x1, y1]: number[]) {
  const p = PNG.sync.read(fs.readFileSync(file));
  const l = (q: number) => p.data[q]! * 0.3 + p.data[q + 1]! * 0.59 + p.data[q + 2]! * 0.11;
  let s = 0;
  for (let y = y0!; y < y1!; y++)
    for (let x = x0!; x < x1!; x++) {
      const i = (y * p.width + x) * 4;
      s += (l(i + 4) - l(i)) ** 2 + (l(i + p.width * 4) - l(i)) ** 2;
    }
  return s / ((x1! - x0!) * (y1! - y0!));
}
// Kiko and the card as the detail camera frames them at 3 s (1080 × 540).
const KIKO = [400, 140, 650, 430],
  CARD = [780, 100, 1040, 460];

/** `frames` is where the two rendered frames go, as a path prefix. */
export async function checkFocusFile(ctx: Context, file: string, before: unknown, frames: string) {
  const text = fs.readFileSync(file, 'utf8');
  // what the Studio left: the detail camera follows Kiko, its keyed distance parked whole; orbit keeps its distance
  assert.match(text, /moga-parked focusDistance "\{\[\{at:\s*2,\s*value:\s*1060\},\s*\{at:\s*4,\s*value:\s*1000\}\]\}"/);
  const at3 = (await plan(ctx, 3)).focus;
  const detail = at3.find((f) => f.camera === 'detail')!,
    orbit = at3.find((f) => f.camera === 'orbit')!;
  assert.deepEqual([detail.on, detail.parked, detail.filming, detail.px], ['kiko', 'keys', true, 1060]);
  assert.deepEqual([orbit.on, orbit.px, orbit.filming], [null, 1200, false]);
  assert.deepEqual(await poses(ctx), before, 'a focus edit moved a camera');
  // the rendered frames: Kiko in focus, then the card, then undone
  fs.mkdirSync(path.dirname(frames), { recursive: true });
  const shot = async (name: string) => {
    const out = frames + '-' + name + '.png';
    await registry.run('export_frame', { composition, t: 3, out, absolute_out: true }, ctx);
    return { kiko: sharpness(out, KIKO), card: sharpness(out, CARD) };
  };
  const kiko = await shot('frame-kiko');
  await registry.run('move_camera', { composition, camera: 'detail', at: 3, focus: 'card' }, ctx);
  const card = await shot('frame-card');
  assert.deepEqual(await poses(ctx), before, 'a focus edit moved a camera');
  await registry.run('undo', {}, ctx);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  // Kiko is crisper with Kiko in focus, the card with the card; each by a wide margin
  assert.ok(kiko.kiko > 3 * card.kiko && card.card > 3 * kiko.card, JSON.stringify({ kiko, card }));
  return { kiko, card };
}
