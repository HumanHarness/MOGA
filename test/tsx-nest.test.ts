// nest_elements on a TSX composition (ops/registry/tsx-nest.ts): the elements picked moved into a new TSX composition
// that starts at the first of them, imported and drawn in their place; both files compile and draw what was drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsx, tsxBoxesAt } from '../ops/tsx-compile.ts';
import type { Lint } from '../core/chat-rpc.ts';
import type { PlacedFrame } from '../core/timeline-rpc.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Rect id="card" start={1} duration={2} w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    <Ellipse id="badge" start={1.5} duration={2} w={40} h={40} x={100} y={100} fill="#fff" />
  </Composition>
);
`;

test('nest_elements moves elements into a new TSX composition drawn in their place', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const at = async (composition: string, t: number) =>
    ((await registry.run('elements_at', { composition, t }, ctx)) as PlacedFrame).elements.map((e) => [e.element, e.box]);
  const before = await at('film', 2);
  const r = await registry.run('nest_elements', { composition: 'film', elements: ['badge', 'card'], name: 'card-part' }, ctx);
  assert.deepEqual(r, {
    composition: 'compositions/film.tsx',
    element: 'card-part',
    nested: 'compositions/card-part.tsx',
    moved: ['badge', 'card'],
    start: 1,
    end: 3.5,
  });
  const outer = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    outer.tops.map((t) => t.src),
    ['import CardPart from "./card-part.tsx";'],
  );
  assert.deepEqual(
    outer.root[0]!.children.map((c) => [c.tag, c.id, c.attrs.start, c.attrs.duration]),
    [
      ['Rect', 'ground', undefined, undefined],
      ['CardPart', 'card-part', '{1}', '{2.5}'],
    ],
  );
  const inner = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'card-part.tsx'), 'utf8')).root[0]!;
  assert.deepEqual(
    inner.children.map((c) => [c.id, c.attrs.start]),
    [
      ['card', '{0}'],
      ['badge', '{0.5}'],
    ],
  );
  for (const c of ['film', 'card-part']) {
    const lint = (await registry.run('lint', { composition: c }, ctx)) as Lint;
    assert.equal(lint.errors, 0, `${c}: ${JSON.stringify(lint.issues)}`);
  }
  // the shapes drawn where they were (the new element adds a box around what it holds)
  const boxes = (xs: unknown[][]) =>
    xs
      .filter((x) => ['ground', 'card', 'badge'].includes((x[0] as string).split('/').at(-1)!))
      .map((x) => `${(x[0] as string).split('/').at(-1)} ${JSON.stringify(x[1])}`)
      .sort();
  assert.deepEqual(boxes(await at('film', 2)), boxes(before));
  await assert.rejects(registry.run('nest_elements', { composition: 'film', elements: ['ground'], name: 'card-part' }, ctx), /exists already/);
});

test('nest_elements refuses what cannot move, and leaves nothing half done', async () => {
  const dir = tmpProject();
  const comps = path.join(dir, 'compositions');
  fs.mkdirSync(comps, { recursive: true });
  const film = `export default (
  <Composition id="film" width={640} height={360} fps={30} duration={5}>
    <Rect id="ground" x={320} y={180} w={640} h={360} fill="#203040" />
    <Null id="card" x={320} y={180} />
    <Rect id="dot" parent="card" x={0} y={0} w={80} h={80} fill="#ff5c8a" />
    <Group id="pair">
      <Rect id="bar" x={320} y={300} w={400} h={20} fill="#8fd3ff" />
    </Group>
  </Composition>
);
`;
  fs.writeFileSync(path.join(comps, 'film.tsx'), film);
  const before = fs.readdirSync(comps).sort();
  const ctx = createContext(dir);
  const refused = async (input: { elements: string[]; id?: string }, why: RegExp) => {
    await assert.rejects(registry.run('nest_elements', { composition: 'film', name: 'part', ...input }, ctx), why);
    assert.deepEqual(fs.readdirSync(comps).sort(), before);
    assert.equal(fs.readFileSync(path.join(comps, 'film.tsx'), 'utf8'), film);
  };
  await refused({ elements: ['ground', 'nope'] }, /nope/);
  await refused({ elements: ['bar'] }, /inside pair/);
  await refused({ elements: ['ground'], id: 'card' }, /"card" is taken/);
  // what one part leans on stays with it: its parent outside, or its child
  await refused({ elements: ['dot'] }, /card/);
  await refused({ elements: ['card'] }, /dot|card/);
});

const TRACKS = `export default (
  <Composition id="cut" timeline="tracks" width={1280} height={720} fps={30} duration={10}>
    <Track id="main">
      <Rect id="bg" w={1280} h={720} x={640} y={360} fill="#101820" start={0} duration={10} />
    </Track>
    <Track id="subs">
      <Text id="s1" text="one" x={640} y={600} start={1} duration={2} />
      <Text id="s2" text="two" x={640} y={600} opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} start={3} duration={2} />
    </Track>
    <Track id="subs2">
      <Text id="s3" text="three" x={640} y={500} start={2} duration={4} />
    </Track>
    <Track id="logo">
      <Ellipse id="dot" w={40} h={40} x={100} y={100} fill="#fff" start={0} duration={10} />
    </Track>
  </Composition>
);
`;

test('nest_elements on a track composition nests clips of several tracks into a track composition', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'cut.tsx');
  fs.writeFileSync(file, TRACKS);
  const ctx = createContext(dir);
  const at = async (composition: string, t: number) =>
    ((await registry.run('elements_at', { composition, t }, ctx)) as PlacedFrame).elements
      .filter((e) => ['bg', 's1', 's2', 's3', 'dot'].includes(e.element.split('/').at(-1)!))
      .map((e) => `${e.element.split('/').at(-1)} ${JSON.stringify(e.box)}`)
      .sort();
  const before = await Promise.all([1.5, 3.5, 5.5].map((t) => at('cut', t)));
  assert.deepEqual(before[1], ['bg', 's2', 's3', 'dot'].map((id) => before[1]!.find((x) => x.startsWith(`${id} `))).sort());
  const r = await registry.run('nest_elements', { composition: 'cut', elements: ['subs/s1', 's2', 'cut/subs2/s3'], name: 'subtitles' }, ctx);
  assert.deepEqual(r, {
    composition: 'compositions/cut.tsx',
    element: 'subtitles',
    nested: 'compositions/subtitles.tsx',
    moved: ['s1', 's2', 's3'],
    start: 1,
    end: 6,
    track: 'subs2',
  });
  const outer = parseTsx(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    outer.root[0]!.children.map((t) => [t.id, t.children.map((c) => [c.tag, c.id, c.attrs.start, c.attrs.duration])]),
    [
      ['main', [['Rect', 'bg', '{0}', '{10}']]],
      ['subs', []],
      ['subs2', [['Subtitles', 'subtitles', '{1}', '{5}']]],
      ['logo', [['Ellipse', 'dot', '{0}', '{10}']]],
    ],
  );
  const inner = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'subtitles.tsx'), 'utf8')).root[0]!;
  assert.equal(inner.attrs.timeline, '"tracks"');
  assert.equal(inner.attrs.duration, '{5}');
  assert.deepEqual(
    inner.children.map((t) => [t.id, t.children.map((c) => [c.id, c.attrs.start])]),
    [
      [
        'subs',
        [
          ['s1', '{0}'],
          ['s2', '{2}'],
        ],
      ],
      ['subs2', [['s3', '{1}']]],
    ],
  );
  // keyframes count from the clip's start, so they move with it
  assert.match(inner.children[0]!.children[1]!.attrs.opacity!, /at: 1/);
  for (const c of ['cut', 'subtitles']) {
    const lint = (await registry.run('lint', { composition: c }, ctx)) as Lint;
    assert.equal(lint.errors, 0, `${c}: ${JSON.stringify(lint.issues)}`);
  }
  assert.deepEqual(await Promise.all([1.5, 3.5, 5.5].map((t) => at('cut', t))), before);
  // what is set on the nested clip is set on everything in it: turned off, no subtitle is drawn
  await registry.run('set_layers', { composition: 'cut', elements: ['subtitles'], off: true }, ctx);
  assert.deepEqual(
    (await at('cut', 3.5)).map((x) => x.split(' ')[0]),
    ['bg', 'dot'],
  );
  await registry.run('undo', {}, ctx);
  // one change, one undo: the clips back where they were and the new composition gone
  await registry.run('undo', {}, ctx);
  assert.equal(fs.readFileSync(file, 'utf8'), TRACKS);
  assert.equal(fs.existsSync(path.join(dir, 'compositions', 'subtitles.tsx')), false);
});

test('nest_elements on a track composition adds a track above the picked ones when they are busy, and refuses a locked one', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'cut.tsx');
  fs.writeFileSync(file, TRACKS.replace('<Track id="logo">', '<Track id="logo" locked={true}>'));
  const ctx = createContext(dir);
  await assert.rejects(registry.run('nest_elements', { composition: 'cut', elements: ['s1', 'dot'], name: 'x' }, ctx), /locked/);
  await assert.rejects(registry.run('nest_elements', { composition: 'cut', elements: ['nope'], name: 'x' }, ctx), /not a clip on a track/);
  // s1 and bg: the stretch 0–10 of `subs` still holds s2
  const r = (await registry.run('nest_elements', { composition: 'cut', elements: ['s1', 'bg'], name: 'base' }, ctx)) as { track: string; tracks: string[] };
  const outer = parseTsx(fs.readFileSync(file, 'utf8')).root[0]!;
  assert.deepEqual(r.tracks, [r.track]);
  assert.deepEqual(
    outer.children.map((t) => [t.id, t.children.map((c) => c.id)]),
    [
      ['main', []],
      ['subs', ['s2']],
      [r.track, ['base']],
      ['subs2', ['s3']],
      ['logo', ['dot']],
    ],
  );
  const lint = (await registry.run('lint', { composition: 'cut' }, ctx)) as Lint;
  assert.equal(lint.errors, 0, JSON.stringify(lint.issues));
});

test('a track named to nest_elements stands for all its clips, and its own name is free for the composition', async () => {
  const dir = tmpProject();
  const file = (name: string) => path.join(dir, 'compositions', `${name}.tsx`);
  fs.mkdirSync(path.dirname(file('x')), { recursive: true });
  const text = (id: string, start: number) => `      <Text id="${id}" text="${id}" x={640} y={600} size={40} start={${start}} duration={1} />\n`;
  const film = `export default (
  <Composition id="film" timeline="tracks" width={1280} height={720} fps={30} duration={8}>
    <Track id="captions" volume={0.5}>
${text('one', 1)}${text('two', 2)}${text('three', 5)}    </Track>
    <Track id="empty" />
  </Composition>
);
`;
  fs.writeFileSync(file('film'), film);
  const ctx = createContext(dir);
  const nest = (track: string) =>
    registry.run('nest_elements', { composition: 'film', elements: [track], name: 'captions' }, ctx) as Promise<Record<string, unknown>>;
  await assert.rejects(nest('empty'), /nothing on it to nest/);
  assert.equal(fs.readFileSync(file('film'), 'utf8'), film);
  const r = await nest('captions');
  assert.deepEqual([r.moved, r.start, r.end, r.track], [['one', 'two', 'three'], 1, 6, 'captions']);
  assert.match(fs.readFileSync(file('captions'), 'utf8'), /<Track id="captions" volume=\{0\.5\}>/);
  for (const name of ['film', 'captions']) {
    const l = (await registry.run('lint', { composition: name }, ctx)) as Lint;
    assert.deepEqual(
      l.issues.filter((x) => x.severity === 'error'),
      [],
      name,
    );
  }
});

test('a composition nested or added is scaled and turned about the middle of its frame, and its picture stays where it was until then', async () => {
  for (const [source, name, elements] of [
    [SOURCE, 'film', ['card', 'badge']],
    [TRACKS, 'cut', ['s1', 's2']],
  ] as const) {
    const dir = tmpProject();
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'compositions', `${name}.tsx`), source);
    const ctx = createContext(dir);
    const run = (op: string, i: Record<string, unknown>) => registry.run(op, i, ctx);
    const { element } = (await run('nest_elements', { composition: name, elements, name: 'part' })) as { element: string };
    const { width, height } = (await compileTsx(dir, `compositions/${name}.tsx`)).composition!;
    /** where the middle and a corner of the nested composition's frame are drawn */
    const seen = async (id: string) => {
      const r = await tsxBoxesAt(dir, `compositions/${name}.tsx`, [2]);
      assert.ok('frames' in r);
      const [a, b, c, d, e, f] = r.frames[0]!.find((box) => box.within.length === 1 && box.within[0] === id)!.parent as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const at = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f].map(Math.round);
      return { middle: at(width / 2, height / 2), corner: at(0, 0) };
    };
    const flat = await seen(element);
    assert.deepEqual(flat, { middle: [width / 2, height / 2], corner: [0, 0] });
    for (const [attr, value] of [
      ['scale', '{0.6}'],
      ['rotate', '{30}'],
    ]) {
      await run('set_tsx_attr', { path: `compositions/${name}.tsx`, element, attr, value });
      const now = await seen(element);
      assert.deepEqual(now.middle, flat.middle, `${name} ${attr}`);
      assert.notDeepEqual(now.corner, flat.corner);
    }
    // one placed from the library too
    const added = (await run('add_elements', { composition: name, items: [{ composition: 'part' }], start: 2 })) as { elements: { element: string }[] };
    assert.deepEqual(await seen(added.elements[0]!.element), flat);
  }
});
