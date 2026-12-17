// The TSX format's 1.0 → 2.0 step (core/tsx-migrate.ts): every layer with its own time, written so the picture stays.
// What it writes, case by case; test/tsx-migrate-frames.test.ts draws each case with the engine of each format.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';
import { migrateTree } from '../core/tsx-migrate.ts';
import { earlier } from '../core/tsx-retime.ts';

export const comp = (body: string, d = 6) =>
  `export default (\n  <Composition id="c" width={320} height={180} fps={10} duration={${d}}>\n${body}\n  </Composition>\n);\n`;
const migrated = (src: string) => {
  const r = migrateTree(parseTsx(src));
  return { text: printTree(r.tree), notes: r.notes };
};
const body = (text: string) => text.split('\n').slice(2, -3).join('\n').trim();

test('a clock group gives its element its time: the element keeps its keys, which counted from the clock already', () => {
  const r = migrated(
    comp(`    <Group id="dot@time" start={1} duration={2}>
      <Ellipse id="dot" w={[{ at: 0, value: 10 }, { at: 1, value: 20 }]} h={10} fill="#fff" />
    </Group>`),
  );
  assert.equal(body(r.text), `<Ellipse id="dot" duration={2} fill="#fff" h={10} start={1} w={[{at: 0, value: 10}, {at: 1, value: 20}]} />`);
  assert.deepEqual(r.notes, []);
});

test('a clock with an offset starts its element where the clock does, read that much further in', () => {
  const r = migrated(
    comp(`    <Group id="v@time" start={1} duration={2} offset={0.5}>
      <Video id="v" src="a.mp4" w={100} h={100} x={(t) => t * 10} />
    </Group>
    <Group id="r@time" start={1} offset={0.5}>
      <Rect id="r" w={[{ at: 0.5, value: 10 }, { at: 1.5, value: 20 }]} h={10} fill="#fff" />
    </Group>`),
  );
  const out = body(r.text);
  // the clip was 0.5 s in when the clock started: its own time starts there, 0.5 s into its file
  assert.ok(out.includes('<Video id="v" duration={2} h={100} offset={0.5} src="a.mp4" start={1} w={100} x={(t) => (t + 0.5) * 10} />'), out);
  // a shape's keys counted from the clock's time 0, which was 0.5 s before its start
  assert.ok(out.includes('<Rect id="r" fill="#fff" h={10} start={1} w={[{at: 0, value: 10}, {at: 1, value: 20}]} />'), out);
});

test('what had a start of its own now counts its keys from it; a clip held before its start is held still', () => {
  const r = migrated(
    comp(`    <Video id="v" src="a.mp4" w={100} h={100} start={1} x={[{ at: 1, value: 0 }, { at: 2, value: 100 }]} />
    <Group id="g" start={2} x={[{ at: 2, value: 0 }, { at: 3, value: 50 }]} speed={2}>
      <Rect id="r" w={10} h={10} fill="#fff" x={[{ at: 0, value: 0 }]} />
    </Group>`),
  );
  const out = body(r.text);
  // 1.0 drew a clip before its start, held at its first frame: it shows from the start of what holds it, its picture
  // held until then
  const v = migrateTree(parseTsx(comp(`    <Video id="v" src="a.mp4" start={1} x={[{ at: 1, value: 0 }]} />`))).tree.root[0]!.children[0]!;
  assert.deepEqual(v.attrs, { src: '"a.mp4"', start: '{0}', time: '{(t) => max(0, t - 1)}', x: '{[{at: 1, value: 0}]}' });
  // a group that runs what it holds at another speed keeps its time; only its own keys move
  assert.ok(out.includes('<Group id="g" speed={2} start={2} x={[{at: 0, value: 0}, {at: 1, value: 50}]}>'), out);
  assert.ok(out.includes('<Rect id="r" fill="#fff" h={10} w={10} x={[{at: 0, value: 0}]} />'), out);
});

test('a scene group gives each child its window and keeps what it does to them', () => {
  const r = migrated(
    comp(`    <Group id="scene" start={2} duration={3} x={[{ at: 2, value: 0 }, { at: 3, value: 10 }]}>
      <Text id="title" text="Hi" opacity={(t) => clamp(t, 0, 1)} />
      <Video id="clip" src="a.mp4" w={10} h={10} start={1} />
      <Group id="inner" start={1} duration={1}>
        <Rect id="r" w={10} h={10} fill="#fff" />
      </Group>
    </Group>`),
  );
  const out = body(r.text);
  // the group's own keys were on the composition's clock: still are, it has no time now
  for (const line of [
    '<Group id="scene" x={[{at: 2, value: 0}, {at: 3, value: 10}]}>',
    '<Text id="title" duration={3} opacity={(t) => clamp(t, 0, 1)} start={2} text="Hi" />',
    '<Video id="clip" duration={3} h={10} src="a.mp4" start={2} time={(t) => max(0, t - 1)} w={10} />',
    '<Group id="inner">',
    '<Rect id="r" duration={1} fill="#fff" h={10} start={3} w={10} />',
  ])
    assert.ok(out.includes(line), `${line}\n${out}`);
});

test('a sound clock leaves its sound under a name of its own', () => {
  const r = migrated(
    comp(`    <Group id="clip@sound" start={1} duration={2}>
      <Audio id="sound" src="a.mp4" />
    </Group>`),
  );
  assert.equal(body(r.text), `<Audio id="clip-sound" duration={2} src="a.mp4" start={1} />`);
});

test('a page keeps playing where it was', () => {
  const r = migrated(
    comp(`    <Group id="p@time" start={1} duration={2}>
      <Html id="p" src="pages/p.html" w={10} h={10} />
    </Group>`),
  );
  assert.equal(body(r.text), `<Html id="p" duration={2} h={10} src="pages/p.html" start={1} w={10} />`);
});

test('a value moved to another clock: keys move, t reads the old time, nothing else changes', () => {
  assert.deepEqual(earlier('{[{ at: 1, value: 2, ease: "out" }]}', 1), { src: '{[{ at: 0, value: 2, ease: "out" }]}' });
  assert.deepEqual(earlier('{(t, p) => sin(t * 2) + p.t}', 0.5), { src: '{(t, p) => sin((t + 0.5) * 2) + p.t}' });
  assert.deepEqual(earlier('{`M0,0 L${t},0`}', -1), { src: '{`M0,0 L${(t - 1)},0`}' });
  assert.deepEqual(earlier('"#fff"', 3), { src: '"#fff"' });
  assert.ok('why' in earlier('{valueAt(t - 1)}', 1));
});

test("a track's clips keep their times, already on the composition's clock; a clock group on a track still folds (#1896)", () => {
  const src = `export default (
  <Composition id="c" timeline="tracks" width={320} height={180} fps={10} duration={9}>
    <Track id="main">
      <Rect id="a" start={0} duration={6} w={10} h={10} fill="#fff" />
      <Rect id="b" start={6} duration={3} w={[{ at: 0, value: 10 }, { at: 1, value: 20 }]} h={10} fill="#fff" />
    </Track>
    <Track id="over">
      <Video id="v" src="a.mp4" start={4} duration={2} offset={1} w={100} h={100} />
      <Group id="dot@time" start={7} duration={1}>
        <Ellipse id="dot" w={10} h={10} fill="#fff" />
      </Group>
    </Track>
  </Composition>
);
`;
  const r = migrateTree(parseTsx(src));
  const [main, over] = r.tree.root[0].children;
  assert.deepEqual(main, parseTsx(src).root[0].children[0]);
  assert.deepEqual(over.children[0], parseTsx(src).root[0].children[1].children[0]);
  assert.deepEqual([over.children[1].id, over.children[1].attrs.start, over.children[1].attrs.duration], ['dot', '{7}', '{1}']);
  assert.deepEqual(r.notes, []);
});
