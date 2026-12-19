// A track's picked clip opens its keyframe rows on the timeline panel (issue 2163; docs/decisions/timeline.md §7.4):
// timeline_rows gives each keyed clip on a track its keyframe chip's counts, the marks along its foot and its TSX node;
// element_params and set_param take the clip by the path its track gives; the clip's keyframes move with it and stay
// where they were on the clock when it is cut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { keyMarks } from '../core/key-shape.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';
import type { ElementParams } from '../core/params.ts';
import type { Layer } from '../core/types.ts';
import { animMarks } from '../ops/registry/anim-keys.ts';

const SOURCE = `export default (
  <Composition id="film" timeline="tracks" width={1280} height={720} fps={30} duration={12}>
    <Track id="main">
      <Rect id="a" w={100} h={100} x={[{ at: 0, value: 100 }, { at: 1, value: 500, ease: [0.2, 0, 0, 1] }]} y={360} fill="#ffffff" start={0} duration={4} />
      <Rect id="b" w={100} h={100} x={640} y={360} fill="#ffffff" start={5} duration={2} />
    </Track>
    <Track id="titles">
      <Text id="t1" text="Hi" x={640} y={360} size={48} opacity={[{ at: 0, value: 0 }, { at: 0.5, value: 1 }]} start={1} duration={3} />
    </Track>
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), SOURCE);
  const ctx = createContext(dir);
  return (name: string, i: Record<string, unknown>): Promise<any> => registry.run(name, { composition: 'film', ...i }, ctx);
}
const clipOf = (r: TimelineRows, element: string) => r.rows.flatMap((x) => x.clips).find((c) => c.element === element)!;

test('a keyed clip on a track carries its counts, its marks and its node; a clip without keyframes none', async () => {
  const run = project();
  const r = (await run('timeline_rows', {})) as TimelineRows;
  const a = clipOf(r, 'main/a');
  assert.deepEqual(a.keys, { values: 1, frames: 2 });
  assert.deepEqual(
    a.marks?.map((m) => m.t),
    [0, 1],
  );
  assert.equal(a.tsx?.tag, 'Rect');
  assert.equal(a.tsx?.keyed, true);
  const b = clipOf(r, 'main/b');
  assert.equal(b.keys, undefined);
  assert.equal(b.marks, undefined);
  assert.deepEqual(
    clipOf(r, 'titles/t1').marks?.map((m) => m.t),
    [0, 0.5],
  );
});

test("a clip's values are read and keyed by the path its track gives", async () => {
  const run = project();
  const p = (await run('element_params', { element: 'main/a' })) as ElementParams;
  assert.deepEqual(
    p.params.find((x) => x.name === 'x')?.stops?.map((s) => s.t),
    [0, 1],
  );
  await run('set_param', { element: 'main/a', name: 'x', t: 2, value: 800 });
  const r = (await run('timeline_rows', {})) as TimelineRows;
  assert.deepEqual(
    clipOf(r, 'main/a').marks?.map((m) => m.t),
    [0, 1, 2],
  );
});

test("a clip's keyframes travel with it, and stay on the clock when it is cut", async () => {
  const run = project();
  await run('move_elements', { elements: ['main/b'], by: 30 });
  await run('move_elements', { elements: ['main/a'], by: 30 });
  let r = (await run('timeline_rows', {})) as TimelineRows;
  const a = clipOf(r, 'main/a');
  assert.equal(a.start, 1);
  assert.deepEqual(
    a.marks?.map((m) => m.t),
    [0, 1],
  );
  // cut half-way through its move: both sides keep every keyframe where it was on the clock, the ones outside a side
  // drawn faded on it, so no frame changes
  await run('split_element', { element: 'main/a', at: 1.5 });
  r = (await run('timeline_rows', {})) as TimelineRows;
  const [first, second] = r.rows.find((x) => x.id === 'main')!.clips;
  assert.deepEqual([first!.element, first!.start, first!.end, second!.start], ['main/a', 1, 1.5, 1.5]);
  for (const c of [first!, second!])
    assert.deepEqual(
      c.marks?.map((m) => c.start + m.t),
      [1, 2],
    );
});

test('keyMarks: each moment once, shaped by the first value with a keyframe there', () => {
  const marks = keyMarks(
    [
      [{ t: 0 }, { t: 1, ease: 'linear' }],
      [{ t: 1, ease: 'hold' }, { t: 2 }],
    ],
    30,
  );
  assert.deepEqual(
    marks.map((m) => m.t),
    [0, 1, 2],
  );
  assert.deepEqual(marks[1]!.shape, { in: 'linear', out: 'linear' });
});

test("a JSON clip's marks are where its segments start and land", () => {
  const fr = (t: unknown) => Math.round(Number(t) * 10);
  const marks = animMarks({ id: 'a', anim: [{ prop: 'x', at: 0.5, dur: 1, from: 0, to: 10 }] } as Layer, fr as never, 10);
  assert.deepEqual(
    marks?.map((m) => m.t),
    [0.5, 1.5],
  );
});
