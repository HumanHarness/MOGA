// The read operations on a TSX composition (ops/registry/tsx-read.ts, ops/tsx-compile.ts): timeline without a time
// lists each element as a track with its time; with t, what is drawn then and where; with t and to, when each element is
// first and last on screen and where it went; with element, that element as written; elements_at answers the same
// frames; lint gives the compiler's findings. Each from the engine's own compiler run as Wasm, with no renderer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { PlacedFrame, PlacedStretch, TimelineOverview } from '../core/timeline-rpc.ts';
import type { Lint } from '../core/chat-rpc.ts';
import type { ElementParams } from '../core/params.ts';
import type { ItemText } from '../core/edit-rpc.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
  </Composition>
);
`;

function project(source = SOURCE) {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), source);
  return { dir, ctx: createContext(dir) };
}

test('timeline without a time lists every element with when it is on screen', async () => {
  const { ctx } = project();
  const o = (await registry.run('timeline', { composition: 'film' }, ctx)) as TimelineOverview;
  assert.deepEqual([o.width, o.height, o.fps, o.duration], [1280, 720, 30, 4]);
  const parts = Object.fromEntries(o.tracks.map((t) => [t.track, t.parts[0]]));
  assert.deepEqual(parts.card, { in: '', element: 'card', start: 1, end: 3 });
  assert.equal(parts.plate!.in, 'card');
  assert.equal(parts.ground!.end, 4);
});

test('timeline at a time gives each element drawn, its box and where it sits', async () => {
  const { ctx } = project();
  const early = (await registry.run('timeline', { composition: 'film', t: 0.5 }, ctx)) as PlacedFrame;
  assert.deepEqual(
    early.elements.map((e) => e.element),
    ['ground'],
    'the card starts at 1s',
  );
  const at = (await registry.run('timeline', { composition: 'film', t: 1 }, ctx)) as PlacedFrame & { size: { width: number } };
  assert.equal(at.size.width, 1280);
  const plate = at.elements.find((e) => e.element === 'plate')!;
  assert.deepEqual(plate.box, { x: 100, y: 150, w: 200, h: 100 });
  assert.equal(plate.place, 'top-left');
  assert.equal(plate.in, 'card');
  // a list of times answers a frame each; elements_at answers the same frames
  const both = (await registry.run('timeline', { composition: 'film', t: [1, 2] }, ctx)) as PlacedFrame[];
  assert.equal(both.length, 2);
  const seen = (await registry.run('elements_at', { composition: 'film', t: [1, 2] }, ctx)) as PlacedFrame[];
  assert.deepEqual(
    seen.map((f) => f.elements.map((e) => [e.element, e.box])),
    both.map((f) => f.elements.map((e) => [e.element, e.box])),
  );
  assert.ok(both[1]!.elements.find((e) => e.element === 'plate')!.box.x > plate.box.x, 'the plate moves right');
});

test('a stretch says when each element is first and last seen, and where it went', async () => {
  const { ctx } = project();
  const s = (await registry.run('timeline', { composition: 'film', t: 0, to: 4 }, ctx)) as PlacedStretch;
  const plate = s.elements.find((e) => e.element === 'plate')!;
  assert.equal(plate.from, 1);
  assert.ok(plate.to >= 2.9 && plate.to < 3, `${plate.to}`);
  assert.ok(plate.boxTo && plate.boxTo.x > plate.box.x);
  assert.equal(s.elements.find((e) => e.element === 'ground')!.boxTo, undefined, 'the ground does not move');
});

test('timeline with an element reads it as written, half way through its time', async () => {
  const { ctx } = project();
  const r = (await registry.run('timeline', { composition: 'film', element: 'plate' }, ctx)) as {
    at: PlacedFrame;
    element: { path: string; tsx: { tag: string; attrs: Record<string, string>; start?: number } };
  };
  assert.equal(r.element.path, 'film/card/plate');
  assert.equal(r.element.tsx.tag, 'Rect');
  assert.equal(r.element.tsx.attrs.fill, '"#6b4f8a"');
  assert.equal(r.at.t, 2);
  await assert.rejects(registry.run('timeline', { composition: 'film', element: 'nope' }, ctx), /no element `nope`/);
});

test('lint gives the compiler findings, and a file that does not compile says why', async () => {
  const { ctx } = project(SOURCE.replace('fill="#6b4f8a"', 'fill="#6b4f8a" wobble={3}'));
  const l = (await registry.run('lint', { composition: 'film' }, ctx)) as Lint;
  const issue = l.issues.find((i) => i.element === 'plate');
  assert.ok(issue, JSON.stringify(l.issues));
  assert.ok(issue.fix.length > 0);
  const broken = project(SOURCE.replace('<Composition id="film"', '<Composition'));
  await assert.rejects(registry.run('timeline', { composition: 'film', t: 1 }, broken.ctx), /does not compile/);
});

test('element_params lists the attributes written, with their type, value and keyframes', async () => {
  const { ctx } = project();
  const p = (await registry.run('element_params', { composition: 'film', element: 'plate', t: 1 }, ctx)) as ElementParams;
  assert.equal(p.tag, 'Rect');
  assert.deepEqual([p.start, p.end], [1, 3]);
  assert.deepEqual(
    p.params.map((x) => x.name),
    ['w', 'h', 'x', 'y', 'fill'],
    'in the order written',
  );
  const x = p.params.find((q) => q.name === 'x')!;
  assert.equal(x.type, 'number');
  assert.ok(x.keyable);
  assert.deepEqual(x.stops, [
    { t: 0, v: 200 },
    { t: 2, v: 1000 },
  ]);
  assert.equal(p.params.find((q) => q.name === 'fill')!.type, 'color');
  assert.equal(p.now!.x, 600, 'half way');
  const bare = (await registry.run('element_params', { composition: 'film', element: 'plate', stops: false }, ctx)) as ElementParams;
  assert.equal(bare.params.find((q) => q.name === 'x')!.stops, undefined);
});

test('read_item gives the composition as written and one element printed alone', async () => {
  const { ctx } = project();
  const whole = (await registry.run('read_item', { kind: 'composition', name: 'film' }, ctx)) as ItemText;
  assert.equal(whole.language, 'tsx');
  assert.equal(whole.text, SOURCE);
  assert.equal(whole.path, 'compositions/film.tsx');
  const one = (await registry.run('read_item', { kind: 'element', name: 'film#card' }, ctx)) as ItemText;
  assert.ok(one.text.startsWith('<Group id="card"'), one.text);
  assert.ok(one.text.includes('  <Rect id="plate"'), one.text);
  assert.equal(one.path, 'compositions/film.tsx · film/card');
});

test('used_in finds the TSX compositions that place this one', async () => {
  const { dir, ctx } = project();
  fs.writeFileSync(
    path.join(dir, 'compositions', 'badge.tsx'),
    `export default (
  <Composition id="badge" width={200} height={200} fps={30} duration={1}>
    <Rect id="dot" w={20} h={20} fill="#fff" />
  </Composition>
);
`,
  );
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    SOURCE.replace('export default (', 'import Badge from "./badge.tsx";\n\nexport default (').replace(
      '    </Group>',
      '      <Badge id="b1" start={0.5} duration={1} />\n    </Group>',
    ),
  );
  const uses = await registry.run('used_in', { composition: 'badge' }, ctx);
  assert.deepEqual(uses, [{ composition: 'compositions/film.tsx', element: 'b1', in: 'card', start: 1.5, end: 2.5 }]);
  assert.deepEqual(await registry.run('used_in', { composition: 'film' }, ctx), []);
});

test("timeline_rows gives an element held by a clock group one row, with the group's time", async () => {
  const { ctx } = project(
    SOURCE.replace('<Rect id="ground"', '<Group id="ground@time" start={0.5} duration={1}><Rect id="ground"').replace(
      'fill="#101820" />',
      'fill="#101820" /></Group>',
    ),
  );
  const r = (await registry.run('timeline_rows', { composition: 'film' }, ctx)) as TimelineRows;
  const row = r.rows.find((x) => x.label === 'ground')!;
  assert.deepEqual(
    [row.id, row.tsx?.path, row.tsx?.tag, row.clips[0]!.start, row.clips[0]!.end],
    ['ground@time/ground', 'film/ground@time/ground', 'Rect', 0.5, 1.5],
  );
  assert.equal(r.rows.length, 3);
});

test('timeline_rows gives the markers, and Notes and Markers are not rows', async () => {
  const { ctx } = project(SOURCE.replace('    <Rect id="ground"', '    <Marker id="drop" at={2} text="beat drop" />\n    <Rect id="ground"'));
  const r = (await registry.run('timeline_rows', { composition: 'film' }, ctx)) as TimelineRows;
  assert.deepEqual(r.markers, [{ id: 'drop', at: 2, text: 'beat drop' }]);
  assert.ok(!r.rows.some((x) => x.label === 'drop'));
});

test("timeline_rows gives a row per element, top first, each group's children naming it", async () => {
  const { ctx } = project();
  const r = (await registry.run('timeline_rows', { composition: 'film' }, ctx)) as TimelineRows;
  assert.equal(r.layout, 'layers');
  assert.deepEqual([r.fps, r.duration], [30, 4]);
  assert.deepEqual(
    r.rows.map((x) => [x.id, x.layer?.group ?? null, x.clips[0]!.start, x.clips[0]!.end]),
    [
      ['card', null, 1, 3],
      ['card/plate', 'card', 1, 3],
      ['ground', null, 0, 4],
    ],
  );
  assert.deepEqual(r.groups, [{ id: 'card', name: 'card' }]);
  assert.deepEqual(
    r.rows.map((x) => x.tsx),
    [
      { path: 'film/card', tag: 'Group', children: ['plate'], keyed: false },
      { path: 'film/card/plate', tag: 'Rect', children: [], keyed: true },
      { path: 'film/ground', tag: 'Rect', children: [], keyed: false },
    ],
  );
});

test('component arguments survive edits, reopening and seeking in element_params', async () => {
  const { dir, ctx } = project(`import Part from '../components/part.tsx';
    export default (<Composition id="film" width={600} height={300} duration={3}>
      <Row id="line"><Rect id="seat" w={20} h={20}/></Row>
      <Part id="p" visible={true} tilt={0} target={ref("seat")}/>
    </Composition>);`);
  fs.mkdirSync(path.join(dir, 'components'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'components', 'part.tsx'),
    `export const params = {
    visible:{type:'boolean',default:true}, tilt:{type:'number',default:0}, target:{type:'layout'}
  };
  export default () => (<Rect id="card" when={visible} x={size(target).x} w={visible?30:10} h={20} rotate={tilt}/>);`,
  );
  const file = 'compositions/film.tsx';
  const set = (attr: string, value: string) => registry.run('set_tsx_attr', { path: file, element: 'p', attr, value }, ctx);
  await set('visible', '{false}');
  await set('tilt', '{[{at:0,value:0},{at:1,value:30}]}');
  await registry.run('edit_tsx', { path: file, edit: { edit: 'rename', element: 'seat', to: 'chair' } }, ctx);
  const p = (await registry.run('element_params', { composition: 'film', element: 'p', t: 1 }, createContext(dir))) as ElementParams;
  const flag = p.params.find((a) => a.name === 'visible')!;
  assert.deepEqual([flag.type, flag.value, flag.keyable], ['boolean', false, false]);
  assert.deepEqual(p.params.find((a) => a.name === 'tilt')!.stops, [
    { t: 0, v: 0 },
    { t: 1, v: 30 },
  ]);
  assert.match(fs.readFileSync(path.join(dir, file), 'utf8'), /ref\(['"]chair['"]\)/);
});
