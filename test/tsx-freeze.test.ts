// A frame held inside a clip in a TSX composition (core/tsx-freeze.ts, ops/registry/tsx-speed.ts freeze_frame): held
// inside, the clip is cut there, a clip of the same file at speed 0 showing that frame comes in, and the rest comes on
// that much later; at the clip's first frame the whole clip comes later; at its end its last frame is held after it and
// nothing moves; at 2× the held frame is the one it showed; what cannot be done is refused with why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { windowOf } from '../core/tsx-time.ts';
import { freezeFrame } from '../core/tsx-freeze.ts';
import { findElement } from '../core/tsx-attr.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

// the clip starts at 1 s for 4 s (format 2.0: its own time)
const film = (video: string) => `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={10}>
    ${video.replace(/^<(\w+) /, '<$1 start={1} duration={4} ')}
    <Text id="title" text="T" start={2} />
  </Composition>
);
`;
const frozen = (r: ReturnType<typeof freezeFrame>) => {
  assert.ok(!('why' in r), 'why' in r ? r.why : '');
  return r;
};
const el = (t: TsxTree, name: string) => {
  const f = findElement(t, name);
  assert.ok(!('why' in f), name);
  return f;
};
const win = (t: TsxTree, name: string) => {
  const w = windowOf(t, el(t, name).path) as { start: number; end: number };
  return [w.start, w.end];
};
const order = (t: TsxTree) => t.root[0]!.children.map((c) => c.id);

test('a frame held inside a clip: cut there, held, and the rest comes on later', () => {
  const r = frozen(freezeFrame(parseTsx(film('<Video id="clip" src="media/a.mp4" offset={2} />')), 'clip', 3, 2));
  assert.deepEqual(order(r.tree), ['clip', 'clip-3', 'clip-2', 'title']);
  assert.deepEqual([r.element, r.later], ['clip-3', 'clip-2']);
  assert.deepEqual(win(r.tree, 'clip'), [1, 3]);
  assert.deepEqual(win(r.tree, 'clip-3'), [3, 5]);
  assert.deepEqual(win(r.tree, 'clip-2'), [5, 7]);
  // the held clip shows the file at 4 s (2 in, 2 s played), still; the rest goes on from there
  assert.deepEqual([el(r.tree, 'clip-3').el.attrs.offset, el(r.tree, 'clip-3').el.attrs.speed], ['{4}', '{0}']);
  assert.equal(el(r.tree, 'clip-2').el.attrs.offset, '{4}');
  // what is beside it keeps its time
  assert.equal(el(r.tree, 'title').el.attrs.start, '{2}');
});

test('at 2× the held frame is the one shown; keyframes on the clip go on from the cut', () => {
  const r = frozen(
    freezeFrame(parseTsx(film('<Video id="clip" src="media/a.mp4" speed={2} opacity={[{ at: 0, value: 0 }, { at: 4, value: 1 }]} />')), 'clip', 2, 1),
  );
  const held = el(r.tree, r.element).el.attrs;
  assert.deepEqual([held.offset, held.speed], ['{2}', '{0}']);
  assert.equal(held.opacity, '{[{at: -1, value: 0}, {at: 3, value: 1}]}');
});

test('at the first frame the whole clip comes later; at the end its last frame is held after it', () => {
  const first = frozen(freezeFrame(parseTsx(film('<Video id="clip" src="media/a.mp4" />')), 'clip', 1, 2));
  assert.deepEqual(order(first.tree), ['clip-2', 'clip', 'title']);
  assert.deepEqual(
    [win(first.tree, 'clip-2'), win(first.tree, 'clip')],
    [
      [1, 3],
      [3, 7],
    ],
  );
  assert.equal(el(first.tree, 'clip-2').el.attrs.offset, undefined);
  const last = frozen(freezeFrame(parseTsx(film('<Video id="clip" src="media/a.mp4" />')), 'clip', 5, 2));
  assert.deepEqual(order(last.tree), ['clip', 'clip-2', 'title']);
  assert.equal(last.later, null);
  assert.deepEqual(
    [win(last.tree, 'clip'), win(last.tree, 'clip-2')],
    [
      [1, 5],
      [5, 7],
    ],
  );
  // the last frame it showed, a frame before its end
  assert.equal(el(last.tree, 'clip-2').el.attrs.offset, '{3.966667}');
});

test('a clip that runs to the end of its parent is held there too; refusals say why', () => {
  const bare = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={6}>
    <Video id="clip" src="media/a.mp4" />
  </Composition>
);
`;
  const r = frozen(freezeFrame(parseTsx(bare), 'clip', 2, 1));
  assert.deepEqual(order(r.tree), ['clip', 'clip-3', 'clip-2']);
  const why = (r: ReturnType<typeof freezeFrame>) => ('why' in r ? r.why : '');
  assert.match(why(freezeFrame(parseTsx(bare), 'clip', 2, 0)), /a frame/);
  assert.match(why(freezeFrame(parseTsx(film('<Video id="clip" src="a.mp4" />')), 'clip', 7, 1)), /inside it/);
  assert.match(why(freezeFrame(parseTsx(film('<Video id="clip" src="a.mp4" speed={[{ at: 0, value: 1 }, { at: 1, value: 2 }]} />')), 'clip', 2, 1)), /keyed/);
  assert.match(why(freezeFrame(parseTsx(film('<Video id="clip" src="a.mp4" time={[{ at: 0, value: 1 }, { at: 1, value: 2 }]} />')), 'clip', 2, 1)), /remapped/);
  assert.match(why(freezeFrame(parseTsx(film('<Rect id="clip" w={1} h={1} />')), 'clip', 2, 1)), /Video/);
});

test('freeze_frame through the operations: frames or seconds, one change, one undo', async () => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/film.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, film('<Video id="clip" src="media/a.mp4" />'));
  const ctx = createContext(dir);
  const before = fs.readFileSync(file, 'utf8');
  assert.deepEqual(await registry.run('freeze_frame', { composition: 'film', element: 'clip', at: '60f' }, ctx), {
    element: 'clip-3',
    start: 2,
    end: 4,
    later: 'clip-2',
  });
  await assert.rejects(registry.run('freeze_frame', { composition: 'film', element: 'title', at: 3 }, ctx), /only a <Video> holds a frame/);
  await registry.run('undo', {}, ctx);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
