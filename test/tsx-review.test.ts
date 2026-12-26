// What an agent changed in a TSX composition, element by element from the tree's diff: changes, revert, review_change
// and edit_change (ops/review.ts, ops/revert.ts, ops/element-history.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { changeRanges, type RangeUnit } from '../studio/features/change-ranges.ts';

const film = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Group id="card">
      <Rect id="plate" start={1} duration={4} w={200} h={100} x={100} y={200} fill="#6b4f8a" />
    </Group>
    <Rect id="b" w={200} h={100} x={300} y={200} fill="#6b4f8a" />
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  ctx.surface = 'mcp';
  const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
  const read = () => fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  return { ctx, run, read };
}

test('a change to a TSX composition is told element by element, and one commit is reverted keeping the later one', async () => {
  const { run, read } = project();
  await run('set_param', { composition: 'film', element: 'plate', name: 'x', value: 150 });
  await run('set_param', { composition: 'film', element: 'b', name: 'x', value: 350 });
  const [later, first] = await run('history', {});
  const ch = await run('changes', { commit: first.id });
  const plate = ch.units.find((u: { id: string }) => u.id === 'c:film/card/plate');
  assert.ok(plate, `units: ${ch.units.map((u: { id: string }) => u.id).join(', ')}`);
  assert.deepEqual([plate.kind, plate.layer, plate.start, plate.end], ['layer', 'card/plate', 1, 5]);
  assert.deepEqual(
    plate.fields.find((f: { path: string }) => f.path.endsWith('/attrs/x')),
    { path: '/root/film/children/card/children/plate/attrs/x', before: '{100}', after: '{150}' },
  );
  // the compare view lights the stretch it is on screen
  const { units } = await run('changes', { commit: first.id });
  assert.deepEqual(changeRanges(units), [{ from: 1, to: 5, status: 'changed' }]);
  await run('revert', { commit: first.id });
  assert.match(read(), /<Rect id="plate" duration=\{4\} fill="#6b4f8a" h=\{100\} start=\{1\} w=\{200\} x=\{100\} y=\{200\} \/>/);
  assert.match(read(), /<Rect id="b" fill="#6b4f8a" h=\{100\} w=\{200\} x=\{350\}/, 'the later change stays');
  void later;
});

test('the compare view joins the stretches of one status, and draws removals where the old version plays them', () => {
  const place = (start: number, end: number) => ({ start, end });
  const units: RangeUnit[] = [
    { status: 'changed', before: place(0, 9), after: place(2, 4) },
    { status: 'changed', after: place(1, 2) },
    { status: 'removed', before: place(5, 6) },
    { status: 'added', after: place(3, 4) },
  ];
  assert.deepEqual(changeRanges(units), [
    { from: 1, to: 4, status: 'changed' },
    { from: 3, to: 4, status: 'added' },
    { from: 5, to: 6, status: 'removed' },
  ]);
  // the old version played a second later: only what it alone shows moves
  assert.deepEqual(changeRanges(units, (t) => t - 1).at(-1), { from: 4, to: 5, status: 'removed' });
});

test('review_change takes back one element of an agent change in a TSX composition, edit_change tunes another', async () => {
  const { run, read } = project();
  const from = (await run('history', {}))[0]?.id ?? (await run('snapshot', { name: 'start' })).id;
  await run('set_param', { composition: 'film', element: 'plate', name: 'x', value: 150 });
  await run('set_param', { composition: 'film', element: 'b', name: 'y', value: 500 });
  const back = await run('review_change', { from, decision: 'rollback', units: ['c:film/b'] });
  assert.deepEqual(back.units, ['c:film/b']);
  assert.match(read(), /id="b" [^>]*y=\{200\}/);
  assert.match(read(), /id="plate" [^>]*x=\{150\}/);
  await run('edit_change', { from, values: [{ unit: 'c:film/card/plate', path: '/root/film/children/card/children/plate/attrs/x', value: '{160}' }] });
  assert.match(read(), /id="plate" [^>]*x=\{160\}/);
});

test('a fix kept for a note on a TSX composition keeps its values, and the trail says when one is set back', async () => {
  const { ctx, run } = project();
  const person = (op: string, input: Record<string, unknown>): Promise<any> => registry.run(op, input, { ...ctx, surface: 'http' });
  const n = await person('add_note', { composition: 'film', t: 2, text: '往右一点', element: 'card/plate' });
  const from = (await run('history', {}))[0].id;
  await run('set_param', { composition: 'film', element: 'plate', name: 'x', value: 180, feedback: [n.id] });
  const kept = await person('review_change', { from, decision: 'accept' });
  assert.deepEqual(kept.answered, [n.id]);
  const [note] = await run('list_notes', { composition: 'film' });
  assert.deepEqual(note.keep, [{ path: '/root/film/children/card/children/plate/attrs/x', rejected: '{100}', accepted: '{180}' }]);
  const verdict = { composition: 'film', id: n.id, verdict: 'accepted' };
  await assert.rejects(run('review_note', verdict), /only a person/);
  await person('review_note', verdict);
  assert.equal((await run('trail', { composition: 'film' })).kept, 'all kept values hold');
  await run('set_param', { composition: 'film', element: 'plate', name: 'x', value: 100 });
  assert.match((await run('trail', { composition: 'film' })).kept, /BROKEN/);
});

const cut = `export default (
  <Composition id="cut" width={1280} height={720} fps={30} duration={9} timeline="tracks">
    <Track id="v1">
      <Rect id="a" start={0} duration={4} w={200} h={100} fill="#6b4f8a" />
      <Rect id="b" start={4} duration={3} w={200} h={100} fill="#6b4f8a" />
      <Rect id="c" start={7} duration={2} w={200} h={100} fill="#6b4f8a" />
    </Track>
    <Track id="v2">
      <Text id="title" start={5} duration={1} text="Hi" size={80} />
    </Track>
  </Composition>
);
`;

test('time cut out of a track composition: the rest follows, and either side can be laid out along time', async () => {
  const { ctx, run } = project();
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'cut.tsx'), cut);
  const from = (await run('snapshot', { name: 'before' })).id;
  await run('trim_elements', { composition: 'cut', elements: ['a'], edge: 'tail', by: -1, ripple: true });
  await run('set_param', { composition: 'cut', element: 'title', name: 'size', value: 120 });
  const ch = await run('changes', { from });
  assert.deepEqual(ch.shifts, { cut: [{ at: 3, by: -1 }] });
  const follows = (id: string) => ch.units.find((u: { layer?: string }) => u.layer === id)?.follows ?? false;
  assert.deepEqual(['v1/a', 'v1/b', 'v1/c', 'v2/title'].map(follows), [false, true, true, false], 'the title also changed size');
  const starts = async (version?: string) => {
    const r = await run('timeline_rows', { composition: 'cut', ...(version ? { version } : {}) });
    return Object.fromEntries(r.rows.flatMap((x: { clips: { element: string; start: number }[] }) => x.clips.map((c) => [c.element, c.start])));
  };
  assert.deepEqual(await starts(from), { 'v2/title': 5, 'v1/a': 0, 'v1/b': 4, 'v1/c': 7 });
  assert.deepEqual(await starts(), { 'v2/title': 4, 'v1/a': 0, 'v1/b': 3, 'v1/c': 6 });
});

test("a version's rows give a placed composition the length it had then", async () => {
  const { ctx, run } = project();
  const write = (name: string, text: string) => fs.writeFileSync(path.join(ctx.project.dir, 'compositions', `${name}.tsx`), text);
  const badge = (seconds: number) => `export default (
  <Composition id="badge" width={640} height={360} fps={30} duration={${seconds}}>
    <Rect id="r" w={100} h={100} x={0} y={0} fill="#6b4f8a" />
  </Composition>
);
`;
  write(
    'host',
    `import Badge from './badge.tsx';

export default (
  <Composition id="host" width={1280} height={720} fps={30} duration={10}>
    <Badge id="nest" start={2} duration={2} offset={1} />
  </Composition>
);
`,
  );
  write('badge', badge(4));
  const before = (await run('snapshot', { name: 'before' })).id;
  write('badge', badge(6));
  const after = (await run('snapshot', { name: 'after' })).id;
  write('badge', badge(3));
  const source = async (version?: string) => (await run('timeline_rows', { composition: 'host', ...(version ? { version } : {}) })).rows[0].clips[0].source;
  assert.deepEqual(await source(before), { start: 1, end: 5 });
  assert.deepEqual(await source(after), { start: 1, end: 7 });
  assert.deepEqual(await source(), { start: 1, end: 4 });
});
