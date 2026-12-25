// The read operations on a TSX composition (ops/registry/tsx-read.ts, ops/tsx-compile.ts): timeline without a time
// lists each element as a track with its time; with t, what is drawn then and where; with t and to, when each element is
// first and last on screen and where it went; with element, that element as written; elements_at answers the same
// frames; lint gives the compiler's findings. Each from the engine's own compiler run as Wasm, with no renderer.
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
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
    <Group id="card">
      <Rect id="plate" start={1} duration={2} w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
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

test('timeline names the composition a nested one places on its track, so a double click on the frame opens it', async () => {
  const { dir, ctx } = project(`import Shot from "./shot.tsx";
export default (
  <Composition id="film" width={400} height={200} fps={30} duration={2}>
    <Rect id="back" x={200} y={100} w={400} h={200} fill="#fff" />
    <Shot id="s" />
  </Composition>
);
`);
  fs.writeFileSync(
    path.join(dir, 'compositions', 'shot.tsx'),
    `export default (
  <Composition id="shot" width={400} height={200} fps={30} duration={2}>
    <Rect id="face" x={200} y={100} w={100} h={50} fill="#000" />
  </Composition>
);
`,
  );
  const o = (await registry.run('timeline', { composition: 'film' }, ctx)) as TimelineOverview;
  const named = Object.fromEntries(o.tracks.map((t) => [t.track, t.composition]));
  assert.equal(named.s, 'shot');
  assert.equal(named.back, null);
});

test('timeline without a time lists every element with when it is on screen', async () => {
  const { ctx } = project();
  const o = (await registry.run('timeline', { composition: 'film' }, ctx)) as TimelineOverview;
  assert.deepEqual([o.width, o.height, o.fps, o.duration], [1280, 720, 30, 4]);
  const parts = Object.fromEntries(o.tracks.map((t) => [t.track, t.parts[0]]));
  assert.deepEqual(parts.card, { in: '', element: 'card', start: 0, end: 4 }, 'a group has no time of its own');
  assert.deepEqual(parts.plate, { in: 'card', element: 'plate', start: 1, end: 3 });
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

test('authored groups keep their ownership even when their names and order match a generated effect pair', async () => {
  const { ctx } = project(`export default (
    <Composition id="film" width={640} height={360} duration={4} fps={30}>
      <Group id="a"><Group id="a:shape"><Rect id="left" x={40} y={50} w={20} h={20} /></Group></Group>
      <Group id="a:picture"><Rect id="right" x={90} y={50} w={20} h={20} /></Group>
    </Composition>
  );`);
  const frame = (await registry.run('elements_at', { composition: 'film', t: 1 }, ctx)) as PlacedFrame;
  const parents = new Map(frame.elements.map((e) => [e.element, e.in]));
  assert.equal(parents.get('left'), 'a:shape');
  assert.equal(parents.get('right'), 'a:picture');
  const overview = (await registry.run('timeline', { composition: 'film' }, ctx)) as TimelineOverview;
  assert.deepEqual(
    overview.tracks.map((t) => t.track),
    ['a', 'a:shape', 'left', 'a:picture', 'right'],
  );
});

test('a generated picture cannot move a namesake group or take its distance to a pick', async () => {
  const { ctx } = project(`export default (
    <Composition id="film" width={640} height={360} duration={3} fps={30}>
      <Rect id="target" x={350} y={100} w={20} h={20} />
      <Group id="a:picture"><Rect id="s" x={100} y={100} w={40} h={40} /></Group>
      <Layer id="other">
        <Rect id="u" x={250} y={100} w={40} h={40} />
        <Draw id="draw" in={[ref("u")]} />
        <Shadow id="a" x={70} y={40} blur={6} in={ref("draw")} />
        <Output id="out" in={ref("a")} />
      </Layer>
    </Composition>
  );`);
  const input = { composition: 'film', t: 1.5 };
  const frame = (await registry.run('elements_at', { ...input, near: ['target'] }, ctx)) as PlacedFrame;
  assert.deepEqual(
    frame.elements.filter((e) => e.element === 'a:picture' || e.element === 'u').map((e) => [e.element, e.box.x, e.gap]),
    [
      ['u', 230, 70],
      ['a:picture', 80, 220],
    ],
  );
  const span = (await registry.run('timeline', { ...input, to: 1.8 }, ctx)) as PlacedStretch;
  const group = span.elements.filter((e) => e.element === 'a:picture');
  assert.equal(group.length, 1);
  assert.equal(group[0]!.box.x, 80);
  assert.equal(group[0]!.boxTo, undefined);
});

test('near ranks each copy by its own box and accepts a picked child path', async () => {
  const { ctx } = project(`export default (
    <Composition id="film" width={640} height={360} duration={4} fps={30}>
      <Rect id="pick" x={30} y={50} w={20} h={20} />
      <Group id="far"><Rect id="face" start={1} x={240} y={50} w={20} h={20} /></Group>
      <Group id="close"><Rect id="face" x={80} y={50} w={20} h={20} /></Group>
    </Composition>
  );`);
  const near = async (element: string, t: number) => {
    const frame = (await registry.run('elements_at', { composition: 'film', t, near: [element] }, ctx)) as PlacedFrame;
    return frame.elements.map((e) => [e.element, e.in, e.gap]);
  };
  assert.ok((await near('close/face', 0)).some(([id, , gap]) => id === 'pick' && gap === 30));
  assert.deepEqual(
    (await near('pick', 2)).filter(([id]) => id === 'face'),
    [
      ['face', 'close', 30],
      ['face', 'far', 190],
    ],
  );
  assert.deepEqual(
    (await near('close/face', 2)).filter(([id]) => id === 'face'),
    [['face', 'far', 140]],
  );
  assert.ok(!(await near('face', 2)).some(([id]) => id === 'face'));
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

test('timeline reads an element a component draws by the name it lists it under, and says which file it is written in', async () => {
  const { dir, ctx } = project(`import Card from "./film/card.tsx";
export default (
  <Composition id="film" width={400} height={200} fps={30} duration={4}>
    <Group id="cards">
      <Card id="left" start={1} duration={2} x={100} />
    </Group>
  </Composition>
);
`);
  fs.mkdirSync(path.join(dir, 'compositions', 'film'));
  const component = (inner: string, imports = '') => `${imports}export default () => (\n  <Group id="root">\n    ${inner}\n  </Group>\n);\n`;
  fs.writeFileSync(path.join(dir, 'compositions', 'film', 'card.tsx'), component('<Badge id="badge" />', 'import Badge from "./badge.tsx";\n'));
  fs.writeFileSync(path.join(dir, 'compositions', 'film', 'badge.tsx'), component('<Rect id="plate" w={40} h={20} fill="#6b4f8a" />'));
  const listed = ((await registry.run('timeline', { composition: 'film', t: 2 }, ctx)) as PlacedFrame).elements.map((e) => e.element);
  assert.ok(listed.some((name) => name.endsWith('/plate')));
  for (const element of listed) {
    const r = (await registry.run('timeline', { composition: 'film', element }, ctx)) as { element: { tsx: { id: string; file?: string; start?: number } } };
    assert.equal(r.element.tsx.id, element.split('/').at(-1));
    if (element.endsWith('/plate')) {
      assert.equal(r.element.tsx.file, 'compositions/film/badge.tsx');
      assert.equal(r.element.tsx.start, 1);
    }
  }
  await assert.rejects(registry.run('timeline', { composition: 'film', element: 'plate' }, ctx), /drawn as `[^`]*\/plate`/);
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
    ['start', 'duration', 'w', 'h', 'x', 'y', 'fill', 'scale', 'rotate', 'opacity', 'scaleX', 'scaleY'],
    'in the order written, then unwritten transform values',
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
  assert.ok(/\n  <Rect\s+id="plate"/.test(one.text), one.text);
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
  assert.deepEqual(uses, [{ composition: 'compositions/film.tsx', element: 'card/b1', in: 'card', start: 0.5, end: 1.5 }]);
  assert.deepEqual(await registry.run('used_in', { composition: 'film' }, ctx), []);
});

test('used_in says when a time of a TSX composition plays in the one that places it, twice under the same id too', async () => {
  const { dir, ctx } = project();
  const write = (name: string, body: string, head = '') =>
    fs.writeFileSync(
      path.join(dir, 'compositions', `${name}.tsx`),
      `${head}export default (\n  <Composition id="${name}" width={200} height={200} fps={30} duration={10}>\n${body}\n  </Composition>\n);\n`,
    );
  write('badge', '    <Rect id="dot" w={20} h={20} fill="#fff" />');
  // on a clock of its own: 0.5 s in at double speed from 3 s; then plainly, from 7 s
  const placed = (id: string, clock: string) => `    <Group id="${id}">\n      <Badge id="c" ${clock} />\n    </Group>`;
  write(
    'film',
    `${placed('a', 'start={3} duration={3} time={[{ at: 0, value: 0.5 }, { at: 3, value: 6.5 }]}')}\n${placed('b', 'start={7} duration={2}')}`,
    'import Badge from "./badge.tsx";\n\n',
  );
  const at = async (t: number) =>
    ((await registry.run('used_in', { composition: 'badge', t }, ctx)) as { element: string; at: number }[]).map((u) => [u.element, u.at]);
  assert.deepEqual(await at(1.5), [
    ['a/c', 3.5],
    ['b/c', 8.5],
  ]);
  // past the stretch it is held inside it
  assert.deepEqual(await at(99), [
    ['a/c', 6 - 1 / 30],
    ['b/c', 9 - 1 / 30],
  ]);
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
      ['card', null, 0, 4],
      ['card/plate', 'card', 1, 3],
      ['ground', null, 0, 4],
    ],
  );
  assert.deepEqual(r.groups, [{ id: 'card', name: 'card' }]);
  assert.deepEqual(
    r.rows.map((x) => x.tsx),
    [
      { path: 'film/card', tag: 'Group', children: ['plate'], keyed: false },
      { path: 'film/card/plate', depth: 'flat', tag: 'Rect', children: [], keyed: true },
      { path: 'film/ground', depth: 'flat', tag: 'Rect', children: [], keyed: false },
    ],
  );
});

test("timeline_rows reads the layer switches set_layers writes as an element's attributes", async () => {
  const { dir, ctx } = project();
  await registry.run('set_layers', { composition: 'film', elements: ['ground'], off: true }, ctx);
  await registry.run('set_layers', { composition: 'film', elements: ['card/plate'], solo: true, locked: true, label: 'teal' }, ctx);
  const text = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  assert.match(text, /<Rect id="ground"[^>]* off=\{true\}/);
  const rows = async () => (await registry.run('timeline_rows', { composition: 'film' }, ctx)) as TimelineRows;
  const byId = (r: TimelineRows) => Object.fromEntries(r.rows.map((x) => [x.id, x.layer]));
  let r = byId(await rows());
  assert.equal(r.ground?.off, true);
  assert.deepEqual([r['card/plate']?.solo, r['card/plate']?.locked, r['card/plate']?.label, r['card/plate']?.off], [true, true, 'teal', undefined]);
  // nothing here plays sound, so no row has a mute switch
  assert.ok(Object.values(r).every((l) => !l?.sound));
  // turned off again, the attribute goes
  await registry.run('set_layers', { composition: 'film', elements: ['ground'], off: false }, ctx);
  r = byId(await rows());
  assert.equal(r.ground?.off, undefined);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), /off=/);
});

test('timeline_rows marks the rows that play sound, and the groups that hold one, for their mute switch', async () => {
  const { ctx } = project(SOURCE.replace('    </Group>', '      <Video id="clip" src="media/clip.webm" x={640} y={360} w={320} h={180} />\n    </Group>'));
  const r = (await registry.run('timeline_rows', { composition: 'film' }, ctx)) as TimelineRows;
  assert.deepEqual(
    r.rows.map((x) => [x.id, !!x.layer?.sound]),
    [
      ['card', true],
      ['card/clip', true],
      ['card/plate', false],
      ['ground', false],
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
  assert.deepEqual([flag.type, flag.value, flag.keyable], ['boolean', false, true]);
  assert.deepEqual(p.params.find((a) => a.name === 'tilt')!.stops, [
    { t: 0, v: 0 },
    { t: 1, v: 30 },
  ]);
  assert.match(fs.readFileSync(path.join(dir, file), 'utf8'), /ref\(['"]chair['"]\)/);
});

import { mapSource, readMap, mapTargets } from '../core/tsx-mapping.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { dependencies } from '../core/tsx-dependencies.ts';
import { tsxParams } from '../studio/features/tsx-keys.ts';

test('Kiko instances share the drawing, keep their own controls and restore omitted layout inputs', async () => {
  const file = 'compositions/film.tsx';
  const source = fs
    .readFileSync('engine/fixture/projects/kiko/compositions/acceptance.tsx', 'utf8')
    .replace('</Composition>', '<Kiko id="twin" slotOf={ref("end")} /></Composition>');
  const { dir, ctx } = project(source);
  fs.cpSync('engine/fixture/projects/kiko/components', path.join(dir, 'components'), { recursive: true });
  const read = () => readTsx(dir, file);
  const initial = read();
  const def = initial.tree.definitions!.Kiko!;
  assert.deepEqual(def.callers, ['kiko', 'twin']);
  assert.equal(def.root.children.length, 5);
  const p = tsxParams(file, initial.tree, true);
  for (const name of ['pitch', 'yaw', 'glassesColor', 'blink'])
    assert.ok(
      p.params.some((x) => x.name === 'twin/' + name && x.keyable),
      name,
    );
  const set = (name: string, t: number, value: unknown) => registry.run('set_param', { composition: 'film', element: 'kiko', name, t, value }, ctx);
  const args = (t: number, element = 'kiko') =>
    registry.run('element_params', { composition: 'film', element, t }, createContext(dir)) as Promise<ElementParams>;
  for (const [name, a, b] of [
    ['blink', true, false],
    ['glassesColor', '#ff0000', '#0000ff'],
    ['pitch', 0, 15],
  ] as const) {
    await set(name, 0, a);
    await set(name, 1, b);
  }
  assert.equal((await args(1)).now!.blink, false);
  assert.equal((await args(29 / 30)).now!.blink, true);
  assert.equal((await args(1, 'twin')).now!.blink, true);
  assert.equal((await args(1, 'twin')).now!.pitch, 0);
  assert.equal((await args(0.5)).now!.glassesColor, 'rgba(128, 0, 128, 1)');
  const bind = (value: string | null, expected: string | null) =>
    registry.run('set_tsx_attr', { path: file, guard: 'layout', element: 'kiko', attr: 'slotOf', value, expected }, ctx);
  const slot = () => read().tree.root[0]!.children.find((c) => c.id === 'kiko')!.attrs.slotOf ?? null;
  await bind('{' + "ref('end')" + '}', slot());
  await assert.rejects(bind(null, '{ref("seat")}'), /changed/);
  await assert.rejects(bind('{ref("kiko")}', slot()), /layout/);
  await bind(null, slot());
  assert.equal(slot(), null);
  await bind('{ref("seat")}', null);
  const before = read().text;
  const update = () =>
    registry.run(
      'set_tsx_attr',
      { path: file, guard: 'definition', instance: 'kiko', element: 'rig/backplate', attr: 'fill', value: '"#f5ccdc"', expected: def.revision },
      ctx,
    );
  await update();
  await assert.rejects(update(), /changed/);
  assert.equal(read().text, before);
  assert.equal(read().tree.definitions!.Kiko!.root.children[0]!.attrs.fill, '"#f5ccdc"');
  assert.equal((await args(1)).now!.pitch, 15);
  await set('blink', 2 / 30, false);
  assert.equal((await args(1 / 30)).now!.blink, true);
  assert.equal((await args(2 / 30)).now!.blink, false);
});

test('trace two consumers in one layer, ignore literals, guard mappings against stale values, keys and formulas', async () => {
  const source = fs
    .readFileSync('examples/camera-pad/controls.tsx', 'utf8')
    .replace('<Draw id="badge-draw"', `<Ellipse id="halo" w={t=>40+prop('wind','value')} h={42} fill="#ff0000"/><Draw id="badge-draw"`)
    .replace("[ref('ring')]", "[ref('ring'),ref('halo')]")
    .replace('</Composition>', `<Text id="literal" text="size('wind').w" /></Composition>`);
  const { dir, ctx } = project(source);
  const file = 'compositions/film.tsx';
  const read = () => readTsx(dir, file);
  const data = (await registry.run('read_tsx', { path: file }, ctx)) as { dependencies: ReturnType<typeof dependencies> };
  assert.deepEqual(
    data.dependencies.edges.filter((e) => e.from.layer === 'wind').map((e) => [e.from.attr, e.to.path, e.to.attr]),
    [
      ['value', 'controls/badge/ring', 'w'],
      ['value', 'controls/badge/halo', 'w'],
      ['value', 'controls/meter/bar', 'h'],
    ],
  );
  const attr = (element: string, attr: string) => mapTargets(read().tree).find((t) => t.element === element && t.attr === attr)!;
  const bar = attr('meter/bar', 'h'),
    ring = attr('badge/ring', 'w');
  assert.equal(bar.map!.high, 40);
  const m = { ...ring.map!, low: 140, high: 20, clamp: true };
  const value = mapSource(m);
  const change = (target: typeof ring) =>
    registry.run('set_tsx_attr', { path: file, guard: 'mapping', element: target.element, attr: target.attr, expected: target.expected, value }, ctx);
  await change(ring);
  assert.deepEqual(readMap(attr('badge/ring', 'w').src), m);
  assert.equal(attr('meter/bar', 'h').src, bar.src);
  const before = read().text;
  await assert.rejects(change(ring), /changed/);
  await assert.rejects(change(attr('badge/halo', 'w')), /original/);
  await assert.rejects(registry.run('set_param', { composition: 'film', element: 'badge', name: 'ring/w', t: 1, value: 30 }, ctx), /formula/);
  assert.equal(read().text, before);
});

test('the content and alignment jump on the given frame, with links and fixed properties protected', async () => {
  const { ctx, dir } = project(`export default (<Composition id="film" width={300} height={180} fps={30} duration={3}>
 <Text id="label" text="old" align="left" locked={false} x={t=>24+t}/>
 </Composition>);`);
  const key = (name: string, t: number, value: unknown) => registry.run('set_param', { composition: 'film', element: 'label', name, t, value }, ctx);
  await key('text', 0, 'old');
  await key('text', 1, "don't");
  await key('align', 0, 'left');
  await key('align', 1, 'center');
  const at = async (t: number) => ((await registry.run('element_params', { composition: 'film', element: 'label', t }, ctx)) as ElementParams).now!;
  assert.equal((await at(1)).text, "don't");
  assert.equal((await at(29 / 30)).align, 'left');
  assert.equal((await at(1)).align, 'center');
  const text = () => fs.readFileSync(path.join(dir, 'compositions/film.tsx'), 'utf8');
  const before = text();
  await assert.rejects(key('locked', 0, true));
  await assert.rejects(key('x', 1, 12), /formula/);
  await assert.rejects(key('align', 1, 'far'));
  assert.equal(text(), before);
});

test('CLI lint names the capped emitter once and clears the warning below capacity', () => {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, '../engine/fixture/source/particles.tsx'), 'utf8');
  const { dir } = project(source.replace('rate={60}', 'rate={100000}'));
  const lint = () => execFileSync(process.execPath, ['cli/moga.ts', 'lint', 'film', '--project', dir], { encoding: 'utf8' });
  const warning = lint();
  assert.equal(warning.match(/particle-limit/g)?.length, 1);
  assert.match(warning, /spout.*100,000.*truncated.*oldest first/);
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), source);
  assert.match(lint(), /film: no lint issues/);
});

test('timeline layers expose the same resting values as preview and refuse keys on fixed choices', async () => {
  const { ctx } = project(`export default (
    <Composition id="film" width={720} height={480} fps={30} duration={4}>
      <Camera id="cam" lens="50mm" shutter={120} />
      <Null id="rig" />
      <Group id="group" />
      <Grade id="grade" exposure={0.2} />
      <Text id="title" text="Hi" weight={500} rotate={t => 90*t} />
      <Image id="photo" src="photo.png" />
      <Video id="movie" src="movie.mp4" speed={2} pitch="keep" fadeOut={1} />
      <Audio id="song" src="song.wav" />
    </Composition>);`);
  const read = async (element: string) => {
    const p = (await registry.run('element_params', { composition: 'film', element }, ctx)) as ElementParams;
    return new Map(p.params.map((x) => [x.name, x]));
  };
  for (const [element, name, value] of [
    ['cam', 'focusDistance', 1000],
    ['cam', 'lens', 1000],
    ['rig', 'rotateX', 0],
    ['group', 'opacity', 1],
    ['grade', 'opacity', 1],
    ['title', 'opacity', 1],
    ['photo', 'logEnabled', true],
    ['movie', 'volume', 1],
    ['song', 'volume', 1],
  ] as const) {
    const x = (await read(element)).get(name);
    assert.ok(x?.keyable, element + '/' + name);
    assert.equal(x.value, value);
  }
  for (const [element, name] of [
    ['cam', 'shutter'],
    ['title', 'weight'],
    ['title', 'rotate'],
    ['movie', 'fadeOut'],
    ['movie', 'pitch'],
  ] as const)
    assert.equal((await read(element)).get(name)?.keyable, false, element + '/' + name);
  await assert.rejects(registry.run('set_param', { composition: 'film', element: 'movie', name: 'pitch', t: 1, value: 'shift' }, ctx), /cannot be keyframed/);
});

test("an Html page's own values come with the label, type and range the page declares, and the ones left out at its default", async () => {
  const { dir, ctx } = project(`export default (
  <Composition id="film" width={400} height={200} fps={30} duration={2}>
    <Html id="dial" src="pages/dial" w={400} h={200} x={200} y={100} param:angle={[{ at: 0, value: 0 }, { at: 1, value: 90 }]} param:shape="soft" />
    <Html id="bare" src="pages/gone.html" w={400} h={200} x={200} y={100} param:angle={12} />
  </Composition>
);
`);
  fs.mkdirSync(path.join(dir, 'pages/dial'), { recursive: true });
  const params = {
    angle: { type: 'number', label: 'Turn', min: 0, max: 360, default: 5, group: 'Look' },
    shape: { type: 'string', default: 'square' },
    tint: { type: 'color', label: 'Tint', default: '#336699' },
  };
  fs.writeFileSync(path.join(dir, 'pages/dial/index.html'), `<!doctype html><script type="application/moga+json">${JSON.stringify({ params })}</script>`);
  const of = async (element: string) => {
    const got = (await registry.run('element_params', { composition: 'film', element }, ctx)) as ElementParams;
    return (name: string) => got.params.find((p) => p.name === name)!;
  };
  const dial = await of('dial');
  const angle = dial('param:angle');
  assert.deepEqual([angle.label, angle.type, angle.min, angle.max, angle.group, angle.stops!.length], ['Turn', 'number', 0, 360, 'Look', 2]);
  assert.deepEqual([dial('param:shape').label, dial('param:shape').type, dial('param:shape').value], ['shape', 'text', 'soft']);
  assert.deepEqual([dial('param:tint').type, dial('param:tint').value, dial('param:tint').keyable], ['color', '#336699', true]);
  // a page that is not there says nothing about a value the element writes
  assert.equal((await of('bare'))('param:angle').label, 'param:angle');

  // a value the element left at its default is set as any other
  await registry.run('set_param', { composition: 'film', element: 'dial', name: 'param:tint', value: '#ff0000' }, ctx);
  assert.equal((await of('dial'))('param:tint').value, '#ff0000');
  assert.match(fs.readFileSync(path.join(dir, 'compositions/film.tsx'), 'utf8'), /param:tint="#ff0000"/);
});

test("the Studio's rows for an Html page's values follow what the page declares", async () => {
  const { dir, ctx } = project(`export default (
  <Composition id="film" width={400} height={200} fps={30} duration={2}>
    <Html id="dial" src="pages/dial.html" w={400} h={200} x={200} y={100} param:turn={40} param:shape="soft" />
    <Html id="bare" src="pages/gone.html" w={400} h={200} x={200} y={100} param:shape="soft" param:tint="#336699" />
  </Composition>
);
`);
  fs.mkdirSync(path.join(dir, 'pages'));
  const params = { turn: { type: 'number', label: 'Turn', min: 0, max: 360 }, shape: { type: 'string' }, size: { type: 'number', default: 12 } };
  fs.writeFileSync(path.join(dir, 'pages/dial.html'), `<script type="application/moga+json">${JSON.stringify({ params })}</script>`);
  const { tree } = readTsx(ctx.project.dir, 'compositions/film.tsx');
  const rows = new Map(tsxParams('compositions/film.tsx', tree, true).params.map((x) => [x.name, x]));
  const turn = rows.get('dial/param:turn')!;
  assert.deepEqual([turn.label, turn.min, turn.max], ['dial · Turn', 0, 360]);
  assert.equal(rows.get('dial/param:size')!.value, 12);
  // a text is a text, also where no page says so: a colour field would refuse it
  assert.equal(rows.get('dial/param:shape')!.type, 'text');
  assert.deepEqual([rows.get('bare/param:shape')!.type, rows.get('bare/param:tint')!.type], ['text', 'color']);
});
