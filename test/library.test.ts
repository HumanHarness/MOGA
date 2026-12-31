// The library: judged examples (good and bad), folders and search. Fast: no browser (still=false).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject, tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('every scope can be judged, and the snapshot keeps exactly what was judged', async () => {
  const base = { composition: 'teaser', still: false };
  for (const [scope, extra, kept] of [
    ['composition', {}, {}],
    ['range', { from: 2, to: 6 }, { from: 2, to: 6 }],
    ['frame', { t: 6, region: { x: 700, y: 400, w: 500, h: 300 }, elements: ['action'] }, { from: 6, to: 6 }],
    ['element', { element: 'team' }, { element: 'team' }],
    ['track', { track: 'team' }, { element: 'team' }],
    ['element', { element: 'intro/intro-look/intro-frame/intro-world/headline' }, { element: 'intro/intro-look/intro-frame/intro-world/headline' }],
    // the names it took before: a scene, and a layer named with its scene
    ['scene', { scene: 'team' }, { element: 'team' }],
    ['layer', { scene: 'intro', layer: 'intro/intro-look/intro-frame/intro-world/headline' }, { element: 'intro/intro-look/intro-frame/intro-world/headline' }],
  ] as const) {
    const e = await run('mark_example', { ...base, ...extra, verdict: 'good', scope, note: scope });
    // an element is kept as a layer of the composition
    assert.equal(e.scope, ['element', 'scene'].includes(scope) ? 'layer' : scope);
    const { files, file, ...where } = (await run('get_example', { id: e.id })).snapshot;
    assert.equal(file, 'compositions/teaser.tsx');
    assert.ok(files[file].includes('id="teaser"'), scope);
    assert.deepEqual(where, kept, scope);
  }
  await assert.rejects(
    run('mark_example', { ...base, scope: 'scene', scene: 'team', verdict: 'bad', note: 'x', region: { x: 0, y: 0, w: 1, h: 1 } }),
    /region/,
  );
});

test('listing an old nested composition mark gives its current address and keeps the snapshot out of the list', async (t) => {
  const dir = path.join(ctx.project.dir, 'library/examples');
  const record = {
    id: 'xold1',
    scope: 'scene',
    scene: 'intro',
    composition: 'removed',
    verdict: 'bad',
    author: 'human',
    note: 'hold',
    createdAt: '2019-01-01',
  };
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, record.id + '.json');
  fs.writeFileSync(file, JSON.stringify({ ...record, snapshot: { scene: { id: 'intro' } } }));
  t.after(() => fs.rmSync(file));
  const { scene, ...fields } = record;
  assert.deepEqual(await run('list_examples', { verdict: 'bad', composition: 'removed', open: true }), [
    { ...fields, scope: 'layer', layer: scene, address: 'removed/intro', gone: true },
  ]);
  assert.deepEqual(await run('list_examples', { verdict: 'good', composition: 'removed' }), []);
});

test('examples live in the project as files', () => {
  assert.ok(fs.readdirSync(path.join(ctx.project.dir, 'library/examples')).length > 0);
});

test('a mark needs a note', async () => {
  await assert.rejects(run('mark_example', { verdict: 'bad', scope: 'scene', composition: 'teaser', scene: 'team', still: false }), /a note/);
});

test('everything can be filed in folders, like a project panel; browse shows a folder or searches below it', async () => {
  const local = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, local);
  for (const name of ['end-slate', 'card-bot', 'card-label']) await run('new_composition', { name });
  await run('make_folder', { folder: '片头/卡片' });
  await run('move_to_folder', { folder: '片头', items: [{ kind: 'composition', name: 'teaser' }] });
  await run('move_to_folder', { folder: '片头/卡片', items: ['card-bot', 'card-label'].map((name) => ({ kind: 'composition', name })) });

  const top = await run('browse', {});
  assert.deepEqual(top.folders, [{ path: '片头', name: '片头', items: 3 }]);
  assert.ok(!top.items.some((r: any) => r.name === 'teaser'));
  assert.ok(top.items.some((r: any) => r.kind === 'composition' && r.name === 'end-slate'));

  const inside = await run('browse', { folder: '片头' });
  assert.deepEqual(inside.folders, [{ path: '片头/卡片', name: '卡片', items: 2 }]);
  assert.deepEqual(
    inside.items.map((r: any) => r.name),
    ['teaser'],
  );

  // a search looks in every folder below; kind narrows it
  const found = await run('browse', { q: 'card', kind: ['composition'], folder: '片头' });
  assert.deepEqual(found.items.map((r: any) => [r.name, r.folder]).sort(), [
    ['card-bot', '片头/卡片'],
    ['card-label', '片头/卡片'],
  ]);

  // renaming carries what is inside; removing a folder files its items one level up and deletes nothing
  const at = async () => (await run('browse', { q: 'card-bot' })).items[0].folder;
  await run('rename_folder', { folder: '片头', to: '开场' });
  assert.equal(await at(), '开场/卡片');
  await run('remove_folder', { folder: '开场/卡片' });
  assert.equal(await at(), '开场');
  await assert.rejects(run('make_folder', { folder: '../x' }), /invalid folder name/);
  await run('remove_folder', { folder: '开场' });
  assert.equal(await at(), '');
});

test('show_in_studio points the Studio at a moment without changing the project', async () => {
  const s = await run('show_in_studio', { composition: 'teaser', t: 6.2, layer: 'cta' });
  assert.equal(s.t, 6.2);
  const file = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'out', 'show.json'), 'utf8'));
  assert.equal(file.element, 'cta');
  await assert.rejects(run('show_in_studio', { composition: 'nope' }), /no composition/);
  await assert.rejects(run('show_in_studio', {}), /say what to show/);
  // or a walk-through of the Studio, played by itself for a recording
  const g = await run('show_in_studio', { guide: 'onboarding', auto: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'out', 'show.json'), 'utf8')).guide, g.guide);
  await assert.rejects(run('show_in_studio', { guide: 'nope' }));
});

test('show_in_studio pins an ordered comparison without writing history, even with TSX alongside JSON', async () => {
  const local = createContext(tmpProject());
  const show = (compare: unknown, other = {}) => registry.run('show_in_studio', { compare, ...other }, local);
  const history = () => registry.run('history', {}, local) as Promise<{ id: string }[]>;
  const notice = () => JSON.parse(fs.readFileSync(path.join(local.project.dir, 'out/show.json'), 'utf8'));
  const a = { composition: 'teaser' };
  const b = { composition: 'teaser-slash' };
  const c = { composition: 'fresh', title: 'A different opening' };
  await show([a, b]);
  assert.deepEqual(notice().compare, [
    { ...a, version: 'now' },
    { ...b, version: 'now' },
  ]);
  assert.deepEqual(await history(), []);

  await registry.run('new_composition', { name: c.composition, tsx: true }, local);
  const before = await history();
  const latest = before[0]!.id;
  const first = before.at(-1)!.id;
  const old = { ...a, version: first };
  const result = await show([c, old, b, a], { t: 2 });
  assert.deepEqual(notice(), result);
  assert.equal(notice().t, 2);
  assert.deepEqual(notice().compare, [{ ...c, version: latest }, old, { ...b, version: latest }, { ...a, version: latest }]);
  assert.deepEqual(await history(), before);
  for (const bad of [[a], [a, b, c, a, b], [a, {}], [a, { ...b, extra: 1 }], [a, { ...b, version: '' }]]) {
    await assert.rejects(show(bad), /invalid input/);
  }
  await assert.rejects(show([a, { composition: 'not-here' }]), /no composition/);
  await assert.rejects(show([a, { ...b, version: 'bad-version' }]), /not found/);
  await assert.rejects(show([a, { ...b, version: first.slice(0, -1) }]), /full commit/);
  await assert.rejects(show([a, { ...c, version: first }]), /not in version/);
  await assert.rejects(show([a, { ...a, version: latest }]), /duplicate/);
  await assert.rejects(show([a, b], { guide: 'onboarding' }), /give compare/);
  await assert.rejects(show([a, b], a), /give compare/);
  assert.deepEqual(notice(), result);
  fs.appendFileSync(path.join(local.project.dir, 'compositions/fresh.tsx'), '\n');
  await show([c, { ...c, version: latest }]);
  assert.deepEqual(notice().compare, [
    { ...c, version: 'now' },
    { ...c, version: latest },
  ]);
  assert.deepEqual(await history(), before);
});

test('show_in_studio plays a tour an agent writes, pointing only at controls the Studio has', async () => {
  // studio_map: each panel and what it is for, every feature; then a question finds the feature and its controls
  const all = await run('studio_map', {});
  assert.ok(all.panels.some((p: { id: string; what: string }) => p.id === 'library' && p.what.includes('素材')));
  assert.ok(all.features.some((f: { id: string }) => f.id === 'preview-history'));
  const found = await run('studio_map', { q: '透明' });
  assert.ok(found.features.some((f: { id: string }) => f.id === 'export-part'));
  assert.ok(found.controls.some((c: { id: string; features?: string[] }) => c.id === 'export-offer-layer' && c.features?.includes('export-part')));
  const lib = await run('studio_map', { panel: 'library' });
  assert.ok(lib.controls.some((c: { id: string; label?: string }) => c.id === 'import' && c.label?.includes('添加素材')));
  assert.ok((await run('studio_map', { q: '新对话' })).controls.some((c: { id: string }) => c.id === 'new-chat'));
  // each step's panel is filled in from the catalogue; a pattern's id (rail-*) is matched
  const s = await run('show_in_studio', {
    tour: {
      title: '把素材放进来',
      steps: [
        { target: 'rail-library', title: '打开素材', body: '左边的「素材」里是工程用到的所有东西。', do: 'press' },
        { target: 'import', title: '添加素材', body: '点这里从电脑里选文件。' },
      ],
    },
  });
  assert.equal(s.tour.steps[1].panel, 'library');
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'out', 'show.json'), 'utf8')).tour.title, '把素材放进来');
  // a control the Studio does not have is refused, with what is close
  await assert.rejects(run('show_in_studio', { tour: { title: 'x', steps: [{ target: 'importt', title: 'x', body: 'x' }] } }), /no control "importt"/);
});

test('search finds Chinese names by pinyin, media files, and keeps a list of kinds (the Studio palette)', async () => {
  const local = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, local);
  const titled = (name: string, title: string) =>
    fs.writeFileSync(
      path.join(local.project.dir, 'compositions', `${name}.tsx`),
      `export const meta = {"title":"${title}"};\nexport default (<Composition id="${name}" width={640} height={360} fps={30} duration={1} />);\n`,
    );
  titled('heroCard', '首页卡片');
  fs.mkdirSync(path.join(local.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(local.project.dir, 'media', '背景音乐.mp3'), Buffer.alloc(16));
  const ids = async (q: string, kind?: unknown) => (await run('search', { q, ...(kind ? { kind } : {}) })).map((h: any) => `${h.kind}:${h.id}`);
  // as written, by whole pinyin, by initials, two characters (no trigram) and three or more (the index)
  for (const q of ['卡片', 'kapian', 'kp', 'shouye kapian', 'syk']) assert.ok((await ids(q, 'composition')).includes('composition:heroCard'), q);
  assert.ok((await ids('beijing')).includes('media:media/背景音乐.mp3'));
  assert.ok((await ids('bjyy', 'media')).includes('media:media/背景音乐.mp3'));
  const mixed = await ids('teaser', ['composition', 'media']);
  assert.ok(mixed.includes('composition:teaser'));
  assert.ok(mixed.every((x: string) => /^(composition|media):/.test(x)));
  assert.deepEqual(await ids('zzzzqq'), []);
  // a change to the project is in the next search (the index is built again)
  titled('endTitle', '片尾标题');
  assert.ok((await ids('pianwei')).includes('composition:endTitle'));
});

test('folder makes, fills and renames a folder in one tool', async () => {
  await run('folder', { folder: '收纳/盒子' });
  await run('folder', { folder: '收纳', items: [{ kind: 'composition', name: 'teaser' }] });
  await run('folder', { folder: '收纳', to: '整理' });
  const hits = await run('search', { kind: 'composition', folder: '整理' });
  assert.ok(JSON.stringify(hits).includes('teaser'), JSON.stringify(hits).slice(0, 200));
});

test('the library lists a composition written in TSX beside the project documents', async () => {
  const local = createContext(tmpProject());
  fs.writeFileSync(
    path.join(local.project.dir, 'compositions', 'film.tsx'),
    'export default (<Composition id="film" width={640} height={360} fps={30} duration={1} />);\n',
  );
  // its graph view places beside it are no composition of their own
  fs.writeFileSync(path.join(local.project.dir, 'compositions', 'film.graph.json'), '{ "layers": {} }\n');
  const listing = (await registry.run('browse', {}, local)) as { items: { name: string; tsx?: string }[] };
  assert.equal(listing.items.find((row) => row.name === 'film')?.tsx, 'compositions/film.tsx');
  assert.ok(!listing.items.some((row) => row.name === 'film.graph'));
  assert.ok(!local.project.list('compositions').includes('film.graph'));
});
