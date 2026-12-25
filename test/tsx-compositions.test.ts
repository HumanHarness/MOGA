import { operationBody } from '../studio/operation-client.ts';
import { runRpcOperation } from '../ops/operation.ts';
// get_composition, set_format and delete_composition on a TSX composition (ops/registry/tsx-compositions.ts), and
// move_elements into another element's row (ops/registry/tsx-timeline.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinations, missing } from '../studio/features/tabs-gone.ts';
import fs from 'node:fs';
import path from 'node:path';
import { filmProject, tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const comp = (id: string, body = '') => `${body ? 'import EndCard from "./end-card.tsx";\n\n' : ''}export default (
  <Composition id="${id}" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />${body}
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), comp('film', '\n    <EndCard id="end" start={3} duration={1} />'));
  fs.writeFileSync(path.join(dir, 'compositions', 'end-card.tsx'), comp('end-card'));
  return { dir, ctx: createContext(dir) };
}

test('get_composition reads a TSX composition as written, or one element', async () => {
  const { ctx } = project();
  const all = (await registry.run('get_composition', { name: 'film' }, ctx)) as { path: string; text: string };
  assert.equal(all.path, 'compositions/film.tsx');
  assert.match(all.text, /<EndCard id="end"/);
  assert.deepEqual(await registry.run('get_composition', { name: 'film', element: 'ground' }, ctx), {
    path: 'film/ground',
    tsx: { id: 'ground', tag: 'Rect', attrs: { w: '{1280}', h: '{720}', x: '{640}', y: '{360}', fill: '"#101820"' }, children: [] },
  });
});

test('set_format changes the size and frame rate', async () => {
  const { dir, ctx } = project();
  const r = await registry.run('set_format', { composition: 'film', width: 1080, height: 1920, fps: 60 }, ctx);
  assert.deepEqual(r, { composition: 'film', meta: { width: 1080, height: 1920, fps: 60, duration: 4 } });
  const root = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!;
  assert.deepEqual([root.attrs.width, root.attrs.height, root.attrs.fps], ['{1080}', '{1920}', '{60}']);
});

test('set_label gives a TSX composition its label and icon, shown in info and the library; null takes one away', async () => {
  const { dir, ctx } = project();
  const run = (name: string, i: Record<string, unknown>): Promise<any> => registry.run(name, i, ctx);
  const shown = async () => {
    const info = (await run('info', {})).compositions.find((c: any) => c.name === 'film');
    const row = (await run('browse', {})).items.find((r: any) => r.kind === 'composition' && r.name === 'film');
    assert.deepEqual([row.label, row.icon], [info.label, info.icon]);
    return [info.label, info.icon];
  };
  assert.deepEqual(await shown(), ['blue', 'layers']);
  assert.deepEqual(await run('set_label', { composition: 'film', label: 'red', icon: 'rocket' }), { composition: 'film', label: 'red', icon: 'rocket' });
  assert.deepEqual(await shown(), ['red', 'rocket']);
  assert.deepEqual(await run('set_label', { composition: 'film', label: null }), { composition: 'film', label: null, icon: 'rocket' });
  assert.deepEqual(await shown(), ['blue', 'rocket']);
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"rocket"', '"cat"'));
  const found = (await run('lint', { composition: 'film' })).issues.filter((x: any) => x.rule === 'composition/label');
  assert.match(found[0].message, /cat/);
  await run('new_composition', { name: 'cut', timeline: 'tracks' });
  assert.equal((await run('info', {})).compositions.find((c: any) => c.name === 'cut').icon, 'track-composition');
});

test('set_format changes the background too, and only what it is given', async () => {
  const { dir, ctx } = project();
  await registry.run('set_format', { composition: 'film', background: '{md.sys.color.surface}' }, ctx);
  const root = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!;
  assert.equal(root.attrs.background, '"{md.sys.color.surface}"');
  assert.deepEqual([root.attrs.width, root.attrs.fps], ['{1280}', '{30}']);
});

test('move_elements takes an element into the row of another: above it from below, below it from above', async () => {
  const { dir, ctx } = project();
  const order = () => parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!.children.map((c) => c.id);
  await registry.run('move_elements', { composition: 'film', elements: ['ground'], by: 0, row: 'end' }, ctx);
  assert.deepEqual(order(), ['end', 'ground']);
  await registry.run('move_elements', { composition: 'film', elements: ['ground'], by: 0, row: 'end' }, ctx);
  assert.deepEqual(order(), ['ground', 'end']);
  await assert.rejects(registry.run('move_elements', { composition: 'film', elements: ['ground', 'end'], by: 0, row: 'end' }, ctx), /row moves one element/);
});

test('delete_composition removes a TSX composition, refused while another draws it', async () => {
  const { dir, ctx } = project();
  await assert.rejects(registry.run('delete_composition', { name: 'end-card' }, ctx), /drawn in compositions\/film\.tsx/);
  assert.deepEqual(await registry.run('delete_composition', { name: 'film' }, ctx), { deleted: 'film' });
  assert.ok(!fs.existsSync(path.join(dir, 'compositions', 'film.tsx')));
  await registry.run('delete_composition', { name: 'end-card' }, ctx);
  await registry.run('undo', {}, ctx);
  assert.ok(fs.existsSync(path.join(dir, 'compositions', 'end-card.tsx')), 'undo brings it back');
});

test('rename moves a TSX composition to its new name, and what imports it follows', async () => {
  const { dir, ctx } = project();
  const r = await registry.run('rename', { kind: 'composition', from: 'end-card', to: 'outro' }, ctx);
  assert.deepEqual(r, { kind: 'composition', from: 'end-card', to: 'outro', updated: ['compositions/film.tsx'] });
  assert.ok(!fs.existsSync(path.join(dir, 'compositions', 'end-card.tsx')));
  const outro = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'outro.tsx'), 'utf8'));
  assert.equal(outro.root[0]!.id, 'outro');
  const film = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'));
  assert.deepEqual(
    film.tops.map((t) => t.src),
    ['import EndCard from "./outro.tsx";'],
  );
  const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as { errors: number };
  assert.equal(lint.errors, 0);
  await assert.rejects(registry.run('rename', { kind: 'composition', from: 'outro', to: 'film' }, ctx), /already/);
});

test('the parts of a composition go with it: what they place is a use, rename and delete take them along', async () => {
  const { dir, ctx } = project();
  const at = (f: string) => path.join(dir, 'compositions', f);
  fs.mkdirSync(at('film'));
  fs.writeFileSync(
    at('film.tsx'),
    comp('film', '\n    <Outro id="outro" start={2} duration={2} />').replace('import EndCard from "./end-card.tsx"', 'import Outro from "./film/outro.tsx"'),
  );
  fs.writeFileSync(
    at('film/outro.tsx'),
    'import EndCard from "../end-card.tsx";\n\nexport default () => (\n  <Group id="root">\n    <EndCard id="end" start={0.5} duration={1} />\n  </Group>\n);\n',
  );
  assert.deepEqual(await registry.run('used_in', { composition: 'end-card' }, ctx), [
    { composition: 'compositions/film.tsx', element: 'outro/end', in: 'outro', start: 2.5, end: 3.5 },
  ]);
  const [use] = (await registry.run('used_in', { composition: 'end-card', t: 0.5 }, ctx)) as { at?: number }[];
  assert.equal(use!.at, 3, 'a time of it is counted through the part');
  const { compositions } = (await registry.run('info', {}, ctx)) as { compositions: { name: string; nests?: string[] }[] };
  assert.deepEqual(compositions.find((c) => c.name === 'film')?.nests, ['end-card'], 'the film, not what its part places, is what opens first');
  await assert.rejects(registry.run('delete_composition', { name: 'end-card' }, ctx), /drawn in compositions\/film\.tsx/);

  await registry.run('rename', { kind: 'composition', from: 'film', to: 'movie' }, ctx);
  await registry.run('rename', { kind: 'composition', from: 'end-card', to: 'close' }, ctx);
  assert.ok(!fs.existsSync(at('film')));
  assert.match(fs.readFileSync(at('movie.tsx'), 'utf8'), /import Outro from "\.\/movie\/outro\.tsx"/);
  assert.match(fs.readFileSync(at('movie/outro.tsx'), 'utf8'), /import EndCard from "\.\.\/close\.tsx"/);
  assert.equal(((await registry.run('lint', { composition: 'movie' }, ctx)) as { errors: number }).errors, 0);
  const listed = (await registry.run('history', { composition: 'movie' }, ctx)) as { op: string }[];
  assert.equal(listed.length, 2, 'a change to a part is a change to the composition');

  await registry.run('delete_composition', { name: 'movie' }, ctx);
  assert.ok(!fs.existsSync(at('movie')));
});

test('an edit from before an offline rename cannot write the replacement at the original path', async () => {
  const { dir, ctx } = project();
  const read = () => runRpcOperation('info', {}, ctx);
  const origin = (await read()).tsxOrigins?.['compositions/film.tsx'];
  const file = path.join(dir, 'compositions/film.tsx');
  await registry.run('rename', { kind: 'composition', from: 'film', to: 'intro' }, ctx);
  fs.writeFileSync(file, comp('film'));
  await registry.run('snapshot', { name: 'reused' }, ctx);
  const next = await read();
  const edit = { path: 'compositions/film.tsx', element: 'ground', attr: 'x', value: '{11}', ifOrigin: origin };
  await assert.rejects(registry.run('set_tsx_attr', edit, ctx), /changed/);
  assert.equal(fs.readFileSync(file, 'utf8'), comp('film'));
  assert.ok(origin);
  assert.equal(next.tsxOrigins?.['compositions/intro.tsx'], origin);
  assert.notEqual(next.tsxOrigins?.[edit.path], origin);
  await registry.run('set_tsx_attr', { ...edit, path: 'compositions/intro.tsx' }, ctx);
  assert.match(fs.readFileSync(path.join(dir, 'compositions/intro.tsx'), 'utf8'), /x=\{11\}/);
});

test('read_tsx confirms a library open before info and guarded HTTP edits survive name reuse', async () => {
  const { dir, ctx } = project();
  const http = { ...ctx, surface: 'http' as const };
  const file = 'compositions/film.tsx';
  const read = await registry.run('read_tsx', { path: file }, http);
  assert.ok(read && typeof read === 'object' && 'origin' in read && typeof read.origin === 'string');
  const edit = { path: file, element: 'ground', attr: 'x', value: '{20}' };
  await assert.rejects(registry.run('set_tsx_attr', edit, http), /Update Studio/);
  await registry.run('set_tsx_attr', edit, { ...ctx, surface: 'cli' });
  await registry.run('rename', { kind: 'composition', from: 'film', to: 'intro' }, ctx);
  await registry.run('new_composition', { name: 'film', tsx: true }, ctx);
  const replacement = fs.readFileSync(path.join(dir, file), 'utf8');
  const guarded = operationBody('set_tsx_attr', { ...edit, ifOrigin: read.origin });
  assert.equal('path' in guarded, false);
  await assert.rejects(registry.run('set_tsx_attr', guarded, http), /changed/);
  await assert.rejects(registry.run('set_tsx_attr', { tsxEdit: edit }, http), /Update Studio/);
  assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), replacement);
  await registry.run('set_tsx_attr', operationBody('set_tsx_attr', { ...edit, value: '{30}', path: 'compositions/intro.tsx', ifOrigin: read.origin }), http);
  assert.match(fs.readFileSync(path.join(dir, 'compositions/intro.tsx'), 'utf8'), /x=\{30\}/);
});

test('a composition written outside MOGA keeps its origin once the history records it', async () => {
  const { dir, ctx } = project();
  const at = (name: string) => path.join(dir, `compositions/${name}.tsx`);
  const origin = async (name: string) => (await runRpcOperation('info', {}, ctx)).tsxOrigins?.[`compositions/${name}.tsx`];
  const record = () => registry.run('snapshot', { name: 'recorded' }, ctx);
  await record();

  fs.writeFileSync(at('added'), comp('added'));
  const added = await origin('added');
  assert.ok(added);
  await record();
  assert.equal(await origin('added'), added);

  fs.renameSync(at('added'), at('moved'));
  assert.equal(await origin('moved'), added);
  await record();
  assert.equal(await origin('moved'), added);

  fs.writeFileSync(at('added'), comp('added', '\n    <Circle id="dot" r={9} />'));
  const again = await origin('added');
  assert.notEqual(again, added);
  await record();
  assert.equal(await origin('added'), again);
});

const operations = ['new_composition', 'rename', 'delete_composition', 'info', 'history', 'set_tsx_attr', 'read_tsx'] as const;
test('a film renamed keeps its origin and so do its parts, whose tabs stay open', async () => {
  const { dir, ctx } = project();
  const origins = async () => (await runRpcOperation('info', {}, ctx)).tsxOrigins!;
  fs.mkdirSync(path.join(dir, 'compositions/film'));
  for (const part of ['close', 'open'])
    fs.writeFileSync(path.join(dir, `compositions/film/${part}.tsx`), `export default () => <Rect id="${part}" h={10} w={10} />;\n`);
  await registry.run('snapshot', { name: 'parts' }, ctx);
  const was = await origins();
  const part = { kind: 'tsx', name: 'compositions/film/close.tsx', origin: was['compositions/film/close.tsx'] };
  assert.ok(part.origin);
  const has = { compositions: [{ name: 'film' }], assets: [], tsxOrigins: was };
  assert.equal(destinations(has, [])(part), part);
  assert.deepEqual(missing([part], has), []);
  await registry.run('rename', { kind: 'composition', from: 'film', to: 'intro' }, ctx);
  const now = await origins();
  for (const f of ['', '/close', '/open']) assert.equal(now[`compositions/intro${f}.tsx`], was[`compositions/film${f}.tsx`]);
  assert.equal(destinations({ compositions: [{ name: 'intro' }], assets: [], tsxOrigins: now }, [])(part)?.name, 'compositions/intro/close.tsx');
});

for (const seed of [811, 812])
  test('composition origins under real operations, seed ' + seed, async () => {
    const { ctx } = project();
    const seen = new Set<string>();
    const run = (op: (typeof operations)[number], input: object) => {
      seen.add(op);
      return registry.run(op, input, ctx);
    };
    const info = () => {
      seen.add('info');
      return runRpcOperation('info', {}, ctx);
    };
    let state = seed;
    const pick = <T>(list: readonly T[]) => list[(state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % list.length]!;
    const file = (name: string) => 'compositions/' + name + '.tsx';
    const names = ['red', 'blue', 'green', 'yellow'];
    const live = new Map<string, string>();
    const retired = new Set<string>();
    const start = (await info()).tsxOrigins?.[file('film')];
    assert.ok(start);
    live.set('film', start);
    for (let i = 0; i < 48; i++) {
      const free = names.filter((n) => !live.has(n));
      const occupied = [...live.keys()];
      const from = pick(occupied);
      const to = pick(free);
      const op = pick(operations);
      if (op === 'new_composition' && to) {
        await run(op, { name: to, tsx: true });
        const id = (await info()).tsxOrigins?.[file(to)];
        assert.ok(id && !retired.has(id) && ![...live.values()].includes(id));
        live.set(to, id);
      } else if (op === 'rename' && to) {
        await run(op, { kind: 'composition', from, to });
        live.set(to, live.get(from)!);
        live.delete(from);
      } else if (op === 'delete_composition' && occupied.length > 1) {
        await run(op, { name: from });
        retired.add(live.get(from)!);
        live.delete(from);
      } else if (op === 'set_tsx_attr') {
        const edit = { path: file(from), element: from, attr: 'width', value: '{' + (1400 + i * 2) + '}' };
        if (retired.size) await assert.rejects(run(op, { ...edit, ifOrigin: pick([...retired]) }), /changed/);
        await run(op, { ...edit, ifOrigin: live.get(from) });
      } else if (op === 'read_tsx') await run(op, { path: file(from), ifOrigin: live.get(from) });
      else if (op === 'history') await run(op, { limit: 2 });
      const now = await info();
      for (const [name, id] of live) assert.equal(now.tsxOrigins?.[file(name)], id, 'step ' + i + ' ' + op);
      for (const name of [...names, 'film']) if (!live.has(name)) assert.equal(now.tsxOrigins?.[file(name)], undefined);
    }
    assert.deepEqual(seen, new Set(operations));
  });

test('each guarded Studio write lacks its required target on a Host that ignores the guard', () => {
  const writes = registry.operations.filter((op) => op.name !== 'read_tsx' && 'ifOrigin' in op.input.properties);
  assert.deepEqual(writes.map((op) => op.name).sort(), [
    'apply_take',
    'apply_tool_console',
    'apply_tool_gesture',
    'bake_control',
    'bake_expression',
    'convert_text',
    'link_value',
    'move_elements',
    'place_nodes',
    'set_parent',
    'set_tsx_attr',
    'set_tsx_attrs',
    'write_tsx_nodes',
  ]);
  for (const op of writes) {
    const body = operationBody(op.name, { ifOrigin: 'start:compositions/a.tsx', path: 'compositions/a.tsx', composition: 'a' });
    const target = op.input.required?.find((field) => field === 'path' || field === 'composition');
    assert.ok(target, op.name);
    assert.equal(Object.hasOwn(body, target), false, op.name);
  }
});

test('a TSX composition takes a description, which goes stale when its file changes', async () => {
  const film = createContext(filmProject());
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, film);
  await go('describe', { ref: 'composition:teaser', text: 'Product launch film' });
  assert.equal((await go('search', { q: 'product launch', kind: 'composition' }))[0].ref, 'composition:teaser');
  assert.equal((await go('lookup', { ref: 'composition:teaser' })).described.stale, undefined);
  await go('set_props', { composition: 'teaser', layer: 'cta', props: { y: 700 } });
  assert.equal((await go('lookup', { ref: 'composition:teaser' })).described.stale, true);
});

test('the library lists a TSX composition with its length, its times and its marks, so it sorts among the rest', async () => {
  const film = createContext(filmProject());
  const file = (n: string) => path.join(film.project.dir, 'compositions', n + '.tsx');
  fs.writeFileSync(file('short'), 'export default <Composition id="short" width={640} height={360} duration={2} fps={30} />;\n');
  const hourAgo = new Date(Date.now() - 3600e3);
  fs.utimesSync(file('teaser'), hourAgo, hourAgo);
  const list = async (i: object): Promise<any[]> => ((await registry.run('browse', { kind: ['composition'], ...i }, film)) as any).items;
  assert.deepEqual(
    (await list({ sort: 'modified' })).map((r) => r.name),
    ['short', 'teaser'],
  );
  assert.deepEqual(
    (await list({ sort: 'duration', order: 'desc' })).map((r) => r.name),
    ['teaser', 'short'],
  );
  await registry.run('mark_example', { composition: 'teaser', scope: 'element', element: 'cta', verdict: 'good', note: 'calm', still: false }, film);
  assert.equal((await list({})).find((r) => r.name === 'teaser').good, 1);
});

test("a search for a token finds a TSX composition's own background too", async () => {
  const film = createContext(filmProject());
  const hits: any[] = (await registry.run('search', { kind: 'element', q: '/\\.surface}/' }, film)) as any;
  assert.deepEqual(hits, [{ kind: 'element', composition: 'teaser', id: 'meta', path: '/teaser', matched: ['background: {md.sys.color.surface}'] }]);
});

test('a composition that is not there is refused with the TSX ones that are', async () => {
  const film = createContext(filmProject());
  await assert.rejects(registry.run('timeline', { composition: 'nope' }, film), /composition "nope" not found\. The compositions: teaser$/);
});
