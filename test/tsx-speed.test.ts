// A clip's speed in a TSX composition (core/tsx-speed.ts, core/tsx-time.ts, ops/registry/tsx-speed.ts): a head trim or a
// cut of a clip at 2× moves its offset on twice as far; one with a keyed speed moves it on by its speed integrated over
// what is trimmed; set_speed keeping the source shortens or lengthens the clip and draws its keyframes with it, keeping
// its duration it changes only the speed; and what cannot be done is refused with why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { timeEdit, windowOf } from '../core/tsx-time.ts';
import { setSpeed } from '../core/tsx-speed.ts';
import { findElement } from '../core/tsx-attr.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { attributes } from '../studio/features/tsx-keys.ts';
import { keyable, trackKind } from '../core/tsx-inputs.ts';

// the clip starts at 1 s for 4 s (format 2.0: its own time)
const film = (video: string) => `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    ${video.replace('<Video ', '<Video start={1} duration={4} ').replace('<Rect ', '<Rect start={1} duration={4} ')}
  </Composition>
);
`;
const ok = (r: { ok: true; tree: TsxTree } | { ok: false; why: string }): TsxTree => {
  assert.ok(r.ok, r.ok ? '' : r.why);
  return r.tree;
};
const el = (t: TsxTree, name: string) => {
  const f = findElement(t, name);
  assert.ok(!('why' in f));
  return f;
};
const win = (t: TsxTree, name: string) => windowOf(t, el(t, name).path) as { start: number; end: number };

test('a head trim of a clip at 2× shows it from twice as far in', () => {
  const t = ok(
    timeEdit(parseTsx(film('<Video id="clip" src="media/a.mp4" offset={2} speed={2} />')), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 }),
  );
  assert.equal(el(t, 'clip').el.attrs.offset, '{4}');
  const cut = ok(timeEdit(parseTsx(film('<Video id="clip" src="media/a.mp4" speed={3} />')), { edit: 'split', element: 'clip', at: 2 }));
  assert.equal(el(cut, 'clip-2').el.attrs.offset, '{3}');
});

test('a clip with a keyed speed trimmed shows from as far in as it played, so what it shows stays', () => {
  const keyed = '<Video id="clip" src="media/a.mp4" speed={[{ at: 0, value: 1 }, { at: 2, value: 3, ease: "linear" }]} />';
  const t = ok(timeEdit(parseTsx(film(keyed)), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 }));
  const v = el(t, 'clip').el;
  assert.equal(v.attrs.start, '{2}');
  // its speed ramps 1 → 2 over the second trimmed: 1.5 source seconds
  assert.equal(v.attrs.offset, '{1.5}');
  assert.equal(v.attrs.speed, "{[{at: -1, value: 1}, {at: 1, value: 3, ease: 'linear'}]}");
  // a ramp on a curve where it is cut is refused with why
  const curved = film('<Video id="clip" src="media/a.mp4" speed={[{ at: 0, value: 1 }, { at: 2, value: 3, ease: "outCubic" }]} />');
  const r = timeEdit(parseTsx(curved), { edit: 'trim', elements: ['clip'], edge: 'head', by: 1 });
  assert.match(r.ok ? '' : r.why, /ramps on a curve/);
});

test('a new speed keeping the source changes the length and draws its keyframes together', () => {
  const src = film('<Video id="clip" src="media/a.mp4" opacity={[{ at: 0, value: 0 }, { at: 4, value: 1 }]} />');
  const t = ok(setSpeed(parseTsx(src), 'clip', 2));
  assert.deepEqual(win(t, 'clip'), { start: 1, end: 3, parentStart: 0 });
  assert.equal(el(t, 'clip').el.attrs.speed, '{2}');
  assert.equal(el(t, 'clip').el.attrs.opacity, '{[{at: 0, value: 0}, {at: 2, value: 1}]}');
  // back to 1× brings it back
  const back = ok(setSpeed(t, 'clip', 1));
  assert.deepEqual(win(back, 'clip'), { start: 1, end: 5, parentStart: 0 });
  // keeping its duration only the speed changes; 0 holds one frame for it
  const same = ok(setSpeed(parseTsx(src), 'clip', 0, 'duration'));
  assert.deepEqual(win(same, 'clip'), { start: 1, end: 5, parentStart: 0 });
  assert.equal(el(same, 'clip').el.attrs.speed, '{0}');
});

test('a clip that runs to the end of its parent gets a duration of its own; refusals say why', () => {
  const bare = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={6}>
    <Video id="clip" src="media/a.mp4" start={1} />
  </Composition>
);
`;
  const t = ok(setSpeed(parseTsx(bare), 'clip', 4));
  assert.deepEqual(win(t, 'clip'), { start: 1, end: 2.25, parentStart: 0 });
  const why = (r: ReturnType<typeof setSpeed>) => (r.ok ? '' : r.why);
  assert.match(why(setSpeed(parseTsx(bare), 'clip', 101)), /from 0/);
  assert.match(why(setSpeed(parseTsx(bare), 'clip', 0)), /keep its duration/);
  assert.match(why(setSpeed(parseTsx(film('<Video id="clip" src="a.mp4" speed={[{ at: 0, value: 1 }, { at: 1, value: 2 }]} />')), 'clip', 2)), /keyed/);
  assert.match(why(setSpeed(parseTsx(film('<Video id="clip" src="a.mp4" time={[{ at: 0, value: 1 }, { at: 1, value: 2 }]} />')), 'clip', 2)), /remapped/);
  assert.match(why(setSpeed(parseTsx(film('<Rect id="clip" w={1} h={1} />')), 'clip', 2)), /Video/);
  // a sound plays at a speed of its own as a video does
  const sound = ok(setSpeed(parseTsx(film('<Audio id="clip" src="media/a.wav" start={1} duration={4} />')), 'clip', 2));
  assert.deepEqual(win(sound, 'clip'), { start: 1, end: 3, parentStart: 0 });
});

test('set_speed through the operations: one change, one undo, a refusal writes nothing', async () => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, film('<Video id="clip" src="media/a.mp4" offset={2} />'));
  const ctx = createContext(dir);
  const run = (i: Record<string, unknown>) => registry.run('set_speed', { composition: 'film', element: 'clip', ...i }, ctx);
  assert.deepEqual(await run({ speed: 2 }), { element: 'clip', speed: 2, start: 1, end: 3 });
  assert.deepEqual(await run({ speed: 0.5, keep: 'duration' }), { element: 'clip', speed: 0.5, start: 1, end: 3 });
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(run({ speed: 0 }), /keep its duration/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  await registry.run('undo', {}, ctx);
  assert.equal(el(parseTsx(fs.readFileSync(file, 'utf8')), 'clip').el.attrs.speed, '{2}');
});

test('a clip at another speed shows whether its sound keeps its pitch, a choice that is not keyed', () => {
  const at = (video: string) => el(parseTsx(film(video)), 'clip').el;
  assert.equal(attributes(at('<Video id="clip" src="media/a.mp4" />')).pitch, undefined);
  assert.equal(attributes(at('<Video id="clip" src="media/a.mp4" speed={2} />')).pitch, '"keep"');
  const sound = at('<Audio id="clip" src="media/a.wav" speed={0.5} pitch="shift" />');
  assert.deepEqual([attributes(sound).speed, attributes(sound).pitch], ['{0.5}', '"shift"']);
  const tree = parseTsx(film('<Audio id="clip" src="media/a.wav" speed={0.5} pitch="shift" />'));
  assert.equal(trackKind(tree, sound, 'pitch', '"shift"'), 'choice');
  assert.equal(keyable('Audio', 'pitch'), false);
});
