// The library: judged examples (good and bad) and templates. Fast: no browser (still=false).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { MG } from '../ops/project.ts';
import { inlineCompositions } from '../core/labels.ts';
import { patchJson } from './patch-json.ts';

const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('timeline groups layers into tracks by the asset they show', async () => {
  const t = await run('timeline', { composition: 'teaser' });
  assert.deepEqual(
    t.compositions.map((s: any) => s.id),
    ['intro', 'team', 'action', 'endcard'],
  );
  const title = t.tracks.find((x: any) => x.track === 'title');
  assert.deepEqual(
    title.parts.map((p: any) => p.element),
    ['headline', 'ask', 'logo'],
  );
  assert.equal(t.tracks.find((x: any) => x.track === 'botCard').parts.length, 3);
});

test('the library opens the source of each composition definition once, including deep inline compositions', async () => {
  const leaf = { id: 'inner', type: 'composition', elements: [{ id: 'caption', type: 'text', props: { text: 'Hello' } }] };
  const outer = { id: 'outer', type: 'composition', elements: [leaf] };
  const local = createContext(jsonProject());
  const doc = {
    version: 2,
    meta: { duration: 4 },
    elements: [outer, ...['one', 'two'].map((id) => ({ id, type: 'composition', props: { composition: 'teaser' } }))],
  };
  await registry.run('put_composition', { name: 'shelf', composition: doc }, local);
  const listing = (await registry.run('browse', { kind: ['composition'] }, local)) as { items: { name: string; inline?: { parent: string } }[] };
  assert.equal(listing.items.filter((row) => row.name === 'teaser').length, 1);
  assert.deepEqual(
    listing.items.filter((row) => row.name.startsWith('shelf')).map((row) => [row.name, row.inline?.parent]),
    [
      ['shelf', undefined],
      ['shelf#outer', ''],
      ['shelf#inner', 'outer'],
    ],
  );
  for (const [name, expected] of [
    ['shelf', doc],
    ['shelf#outer', outer],
    ['shelf#inner', leaf],
  ] as const) {
    const result = (await registry.run('read_item', { kind: 'composition', name }, local)) as { language: string; text: string };
    assert.equal(result.language, 'json');
    assert.deepEqual(JSON.parse(result.text), expected);
  }
});

test('a layer reads as it is written: an inline one as JSON, a code layer as its page', async () => {
  const kicker = await run('read_item', { kind: 'layer', name: 'teaser#kicker' });
  assert.equal(kicker.language, 'json');
  assert.equal(JSON.parse(kicker.text).id, 'kicker');
  assert.equal(kicker.title, 'kicker');
  const html = '<canvas id="c"></canvas><script>window.seek = () => {};</script>';
  const added = await run('add_code', { composition: 'teaser', into: 'intro', html });
  const code = await run('read_item', { kind: 'layer', name: `teaser#${added.element}` });
  assert.equal(code.language, 'html');
  assert.equal(code.text, html);
  await assert.rejects(run('read_item', { kind: 'layer', name: 'teaser#nope' }), /no element "nope"/);
  await assert.rejects(run('read_item', { kind: 'layer', name: 'kicker' }), /<composition>#<element>/);
});

test('a track of a nested composition names it, so the Studio can open it', async () => {
  const t = await run('timeline', { composition: 'teaser' });
  assert.ok(t.tracks.every((x: any) => x.composition === null));
  await patchJson(run, {
    name: 'teaser',
    patch: [
      {
        op: 'add',
        path: '/elements/0/elements/-',
        value: { id: 'slash', type: 'composition', props: { composition: 'teaser-slash', x: 960, y: 540, w: 480, h: 270 } },
      },
    ],
  });
  const nested = (await run('timeline', { composition: 'teaser' })).tracks.find((x: any) => x.track === 'slash');
  assert.equal(nested.composition, 'teaser-slash');
});

test('an element moves among the elements of the composition it is in, or into another nested one', async () => {
  const order = async (into: string) =>
    (await run('get_composition', { name: 'teaser' })).elements.find((s: any) => s.id === into).elements.map((l: any) => l.id);
  assert.ok((await order('intro')).includes('headline'));
  await run('move_element', { composition: 'teaser', element: 'headline', to: 'front' });
  assert.equal((await order('intro')).at(-1), 'headline');
  await run('move_element', { composition: 'teaser', element: 'headline', to: 'backward' });
  assert.equal((await order('intro')).at(-2), 'headline');
  await run('move_element', { composition: 'teaser', element: 'headline', to: 'back' });
  assert.equal((await order('intro'))[0], 'headline');
  await run('move_element', { composition: 'teaser', element: 'headline', into: 'team' });
  assert.equal((await order('team')).at(-1), 'headline');
  await run('move_element', { composition: 'teaser', element: 'headline', into: 'intro' });
  await assert.rejects(run('move_element', { composition: 'teaser', element: 'intro', into: 'intro' }), /into itself/);
  await assert.rejects(run('move_element', { composition: 'teaser', element: 'nope', to: 'front' }), /not in teaser/);
});

test('every scope can be judged, and the snapshot keeps exactly what was judged', async () => {
  const base = { composition: 'teaser', still: false };
  for (const [scope, extra] of [
    ['composition', {}],
    ['range', { from: 2, to: 6 }],
    ['frame', { t: 6, region: { x: 700, y: 400, w: 500, h: 300 }, elements: ['cta'] }],
    ['element', { element: 'team' }],
    ['track', { track: 'botCard' }],
    ['element', { element: 'headline' }],
    // the names it took before: a scene, and a layer named with its scene
    ['scene', { scene: 'team' }],
    ['layer', { scene: 'intro', layer: 'headline' }],
  ] as const) {
    const e = await run('mark_example', { ...base, ...extra, verdict: 'good', scope, note: scope });
    // an element is kept as a layer of the composition
    assert.equal(e.scope, ['element', 'scene'].includes(scope) ? 'layer' : scope);
    const full = await run('get_example', { id: e.id });
    assert.ok(full.snapshot, scope);
  }
  const range = (await run('list_examples', { composition: 'teaser' })).find((e: any) => e.scope === 'range');
  assert.deepEqual(
    (await run('get_example', { id: range.id })).snapshot.scenes.map((s: any) => s.id),
    ['intro', 'team', 'action'],
  );
  const asset = await run('mark_example', { scope: 'asset', asset: 'ctaButton', verdict: 'good', note: 'the CTA', still: false });
  assert.equal(asset.asset, 'ctaButton');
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

test('a bad element that comes back unchanged fails lint; changing it clears the failure', async () => {
  const e = await run('mark_example', {
    composition: 'teaser',
    scope: 'layer',
    scene: 'action',
    layer: 'cta',
    verdict: 'bad',
    note: '按下时形状来回变形',
    still: false,
  });
  const repeat = async () => (await run('lint', { composition: 'teaser', render: false })).issues.filter((x: any) => x.rule === 'example/repeat');
  assert.deepEqual(
    (await repeat()).map((x: any) => [x.element, x.example, x.severity]),
    [['cta', e.id, 'error']],
  );
  // the same element in another composition is caught too
  const doc = await run('get_composition', { name: 'teaser' });
  const action = doc.elements.find((s: any) => s.id === 'action');
  await run('put_composition', {
    name: 'copy',
    composition: { ...doc, notes: [], meta: { ...doc.meta, duration: 2 }, elements: [{ ...action, start: 0, end: 2 }] },
  });
  assert.ok((await run('lint', { composition: 'copy', render: false })).issues.some((x: any) => x.rule === 'example/repeat'));
  const cta = action.elements.findIndex((l: any) => l.id === 'cta');
  await run('set_props', { composition: 'teaser', layer: 'cta', props: { y: action.elements[cta].props.y + 40 } });
  assert.deepEqual(await repeat(), []);
  const open = await run('check_examples', { composition: 'teaser' });
  assert.ok(open.open.some((x: any) => x.id === e.id));
  await assert.rejects(run('guard_example', { id: e.id, rule: 'no/such-rule' }), /unknown rule/);
  await run('remove_example', { id: e.id });
  assert.ok(!(await run('list_examples', { verdict: 'bad' })).some((x: any) => x.id === e.id));
});

test('a good layer becomes an asset; a good scene becomes a clip template that inserts in whole frames', async () => {
  const layer = await run('mark_example', {
    composition: 'teaser',
    scope: 'layer',
    scene: 'team',
    layer: 'card2',
    verdict: 'good',
    note: '卡片',
    still: false,
  });
  const r = await run('promote_example', { id: layer.id, name: 'goodCard' });
  assert.equal(r.asset, 'goodCard');
  assert.equal((await run('get_asset', { name: 'goodCard' })).type, (await run('get_asset', { name: 'botCard' })).type);
  assert.deepEqual((await run('get_example', { id: layer.id })).promoted, { asset: 'goodCard' });
  await assert.rejects(run('promote_example', { id: layer.id, name: 'goodCard' }), /already exists/);

  const scene = await run('mark_example', { composition: 'teaser', scope: 'scene', scene: 'team', verdict: 'good', note: '三张卡片依次弹出', still: false });
  await run('promote_example', { id: scene.id, name: 'cardTrio' });
  const { duration } = await run('get_template', { name: 'cardTrio' });
  assert.deepEqual(await run('list_templates', {}), [{ name: 'cardTrio', kind: 'clip', duration, description: scene.note, from: scene.id }]);
  const out = await run('use_template', { template: 'cardTrio', composition: 'teaser', at: 8 });
  assert.deepEqual(
    out.elements.map((s: any) => [s.id, s.start, s.end]),
    [
      ['intro', 0, 2.667],
      ['team', 2.667, 5.333],
      ['action', 5.333, 8],
      ['team-2', '240f', '320f'],
      ['endcard', '320f', '400f'],
    ],
  );
  const lint = await run('lint', { composition: 'teaser', render: false });
  assert.ok(!lint.issues.some((x: any) => x.rule === 'timeline/off-frame' || x.rule === 'timeline/gap'));
});

test('a good track becomes a track template laid onto existing scenes', async () => {
  const e = await run('mark_example', { composition: 'teaser', scope: 'track', track: 'subtitle', verdict: 'good', note: '副标题', still: false });
  const r = await run('promote_example', { id: e.id, name: 'subs' });
  assert.equal(r.value.kind, 'track');
  await run('put_composition', {
    name: 'blank',
    composition: { meta: { width: 1920, height: 1080, fps: 30 }, scenes: [{ id: 'a', start: 0, end: 12, layers: [] }] },
  });
  await run('use_template', { template: 'subs', composition: 'blank', at: 0 });
  const layers = (await run('get_composition', { name: 'blank' })).elements;
  assert.deepEqual(
    layers.map((l: any) => [l.id, l.use]),
    [
      ['sub', 'subtitle'],
      ['url', 'subtitle'],
    ],
  );
});

test('examples live in the project as files', () => {
  assert.ok(fs.readdirSync(path.join(ctx.project.dir, 'library/examples')).length > 0);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'library/templates/cardTrio.json')));
});

test('every judgement has an address, and search finds things by words, path and verdict', async () => {
  const bad = await run('mark_example', {
    composition: 'teaser',
    scope: 'frame',
    t: 6.2,
    region: { x: 760, y: 560, w: 400, h: 160 },
    layers: ['cta'],
    verdict: 'bad',
    note: '按钮按下时形状来回变形 @agent',
    tags: ['press'],
    still: false,
  });
  await run('mark_example', { composition: 'teaser', scope: 'element', element: 'logo', verdict: 'good', note: 'logo 落定干净', still: false });
  const listed = await run('list_examples', {});
  assert.ok(listed.some((e: any) => e.address === 'teaser@6.2s#760,560,400,160'));
  assert.ok(listed.some((e: any) => e.address === 'teaser/logo'));
  const hits = await run('search', { q: 'cta 不好' });
  assert.equal(hits[0].id, bad.id);
  assert.ok(hits.every((h: any) => h.verdict === 'bad'));
  assert.equal((await run('search', { q: '@agent press' }))[0].id, bad.id);
  assert.deepEqual(
    (await run('search', { q: 'teaser/logo', kind: 'example' })).map((h: any) => h.address),
    ['teaser/logo'],
  );
  assert.ok((await run('search', { q: 'button', kind: 'asset' })).some((h: any) => h.id === 'ctaButton'));
});

test('a mark needs a note', async () => {
  await assert.rejects(run('mark_example', { verdict: 'bad', scope: 'scene', composition: 'teaser', scene: 'team', still: false }), /a note/);
});

test('part of an element is judged on both clocks: the film and the element itself', async () => {
  const t = await run('timeline', { composition: 'teaser' });
  const p = t.tracks.flatMap((x: any) => x.parts).find((x: any) => x.in === 'team');
  const from = +(p.start + 0.5).toFixed(3),
    to = +(p.start + 1).toFixed(3);
  const e = await run('mark_example', {
    verdict: 'bad',
    scope: 'element',
    composition: 'teaser',
    element: p.element,
    from,
    to,
    note: '这半秒抖',
    still: false,
  });
  assert.deepEqual(e.local, { from: 0.5, to: 1 });
  assert.match((await run('list_examples', {})).find((x: any) => x.id === e.id).address, new RegExp(`^teaser/${p.element}@`));
  await assert.rejects(
    run('mark_example', {
      verdict: 'bad',
      scope: 'layer',
      composition: 'teaser',
      scene: 'team',
      layer: p.element,
      from: p.end + 1,
      to: p.end + 2,
      note: 'x',
      still: false,
    }),
    /must lie inside/,
  );
});

test('deleting a resource takes what was made from it; marks on it stay watchable and list as gone, or go too', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  await run('put_composition', { name: 'draft', composition: doc });
  const out = path.join(ctx.project.dir, 'out', 'preview');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'draft-f0-10.mp4'), 'x');
  fs.writeFileSync(path.join(out, 'drafty-f0-10.mp4'), 'x'); // another composition's, kept
  const kept = await run('mark_example', { verdict: 'bad', scope: 'scene', composition: 'draft', scene: 'team', note: '废稿', still: false });
  const gone = await run('mark_example', { verdict: 'bad', scope: 'scene', composition: 'draft', scene: 'intro', note: '也删', still: false });

  const r = await run('delete_composition', { name: 'draft' });
  assert.deepEqual(r.removed, ['out/preview/draft-f0-10.mp4']);
  assert.deepEqual(r.examples_kept.sort(), [kept.id, gone.id].sort());
  assert.ok(fs.existsSync(path.join(out, 'drafty-f0-10.mp4')));
  const listed = (await run('list_examples', {})).find((x: any) => x.id === kept.id);
  assert.equal(listed.gone, true);
  await assert.rejects(run('get_composition', { name: 'draft' }), /not found/);

  // an asset still on screen cannot go; an unused one takes its marks along when asked
  await assert.rejects(run('delete_asset', { name: 'botCard' }), /still shown in teaser/);
  await run('put_asset', { name: 'spare', asset: await run('get_asset', { name: 'botCard' }) });
  const m = await run('mark_example', { verdict: 'good', scope: 'asset', asset: 'spare', note: '好看', still: false });
  const d = await run('delete_asset', { name: 'spare', examples: 'delete' });
  assert.deepEqual(d.examples_deleted, [m.id]);
  assert.ok(!(await run('list_examples', {})).some((x: any) => x.id === m.id));

  // clean frees caches and files no example points at, and names broken links
  const lib = path.join(ctx.project.dir, 'library', 'examples');
  fs.writeFileSync(path.join(lib, 'xstale.mp4'), 'xx');
  fs.mkdirSync(path.join(ctx.project.dir, 'out', 'cache', 'frames'), { recursive: true });
  const frames = path.join(ctx.project.dir, 'out', 'cache', 'frames');
  fs.writeFileSync(path.join(frames, 'a.png'), 'abc');
  const idle = new Date(Date.now() - 10 * 60_000);
  fs.utimesSync(path.join(frames, 'a.png'), idle, idle);
  // a frame a render is using now stays (ops/cache-store.ts)
  fs.writeFileSync(path.join(frames, 'busy.png'), 'abc');
  const dry = await run('clean', { dry_run: true });
  assert.ok(dry.would_remove.includes('library/examples/xstale.mp4'));
  assert.ok(dry.bytes >= 5);
  assert.ok(fs.existsSync(path.join(lib, 'xstale.mp4')));
  await run('clean', {});
  assert.ok(!fs.existsSync(path.join(lib, 'xstale.mp4')));
  assert.deepEqual(fs.readdirSync(frames), ['busy.png']);
});

test('everything can be filed in folders, like a project panel; browse shows a folder or searches below it', async () => {
  await run('make_folder', { folder: '片头/卡片' });
  await run('move_to_folder', { folder: '片头', items: [{ kind: 'composition', name: 'teaser' }] });
  await run('move_to_folder', {
    folder: '片头/卡片',
    items: [
      { kind: 'asset', name: 'botCard' },
      { kind: 'asset', name: 'cardLabel' },
    ],
  });

  const top = await run('browse', {});
  const doc = ctx.project.get('compositions', 'teaser');
  const definitions = inlineCompositions(doc);
  assert.deepEqual(top.folders, [{ path: '片头', name: '片头', items: 3 + definitions.length }]);
  assert.ok(!top.items.some((r: any) => r.name === 'teaser'));
  assert.ok(top.items.some((r: any) => r.kind === 'composition' && r.name === 'teaser-slash'));

  const inside = await run('browse', { folder: '片头' });
  assert.deepEqual(inside.folders, [{ path: '片头/卡片', name: '卡片', items: 2 }]);
  assert.deepEqual(
    inside.items.map((r: any) => r.name),
    ['teaser', ...definitions.map((el) => `teaser#${el.id}`)],
  );

  // a search looks in every folder below; kind narrows it
  const found = await run('browse', { q: 'card', kind: ['asset'], folder: '片头' });
  assert.deepEqual(found.items.map((r: any) => [r.name, r.folder]).sort(), [
    ['botCard', '片头/卡片'],
    ['cardLabel', '片头/卡片'],
  ]);

  // renaming carries what is inside; removing a folder files its items one level up and deletes nothing
  await run('rename_folder', { folder: '片头', to: '开场' });
  assert.equal((await run('browse', { q: 'botCard' })).items[0].folder, '开场/卡片');
  await run('remove_folder', { folder: '开场/卡片' });
  assert.equal((await run('browse', { q: 'botCard' })).items[0].folder, '开场');
  await assert.rejects(run('make_folder', { folder: '../x' }), /invalid folder name/);
  await run('remove_folder', { folder: '开场' });
  assert.equal((await run('browse', { q: 'botCard' })).items[0].folder, '');
});

test('show_in_studio points the Studio at a moment without changing the project', async () => {
  const s = await run('show_in_studio', { composition: 'teaser', t: 6.2, layer: 'cta' });
  assert.equal(s.t, 6.2);
  const file = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'out', 'show.json'), 'utf8'));
  assert.equal(file.element, 'cta');
  await assert.rejects(run('show_in_studio', { composition: 'nope' }), /no composition/);
  await assert.rejects(run('show_in_studio', {}), /say what to show/);
  // or a walk-through of the Studio, played by itself for a recording
  const g = await run('show_in_studio', { guide: 'studio', auto: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'out', 'show.json'), 'utf8')).guide, g.guide);
  await assert.rejects(run('show_in_studio', { guide: 'nope' }));
});

test('show_in_studio pins an ordered comparison without writing history, even with TSX alongside JSON', async () => {
  const local = createContext(jsonProject());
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
  await assert.rejects(show([a, b], { guide: 'studio' }), /give compare/);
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
  await run('put_asset', { name: 'heroCard', asset: { description: '首页卡片', type: 'text', props: { text: '你好' } } });
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media', '背景音乐.mp3'), Buffer.alloc(16));
  const ids = async (q: string, kind?: unknown) => (await run('search', { q, ...(kind ? { kind } : {}) })).map((h: any) => `${h.kind}:${h.id}`);
  // as written, by whole pinyin, by initials, two characters (no trigram) and three or more (the index). Asked among
  // assets: earlier tests leave feedback and history whose ids are the time in base 36, and a two-letter word is inside
  // them for minutes at a time ("kp" from 17:32 to 18:00 UTC on 12 Dec 2026), enough to push heroCard off the page
  for (const q of ['卡片', 'kapian', 'kp', 'shouye kapian', 'syk']) assert.ok((await ids(q, 'asset')).includes('asset:heroCard'), q);
  assert.ok((await ids('beijing')).includes('media:media/背景音乐.mp3'));
  assert.ok((await ids('bjyy', 'media')).includes('media:media/背景音乐.mp3'));
  const mixed = await ids('teaser', ['composition', 'asset']);
  assert.ok(mixed.includes('composition:teaser'));
  assert.ok(mixed.every((x: string) => /^(composition|asset):/.test(x)));
  assert.deepEqual(await ids('zzzzqq'), []);
  // a change to the project is in the next search (the index is built again)
  await run('put_asset', { name: 'endTitle', asset: { description: '片尾标题', type: 'text', props: { text: 'bye' } } });
  assert.ok((await ids('pianwei')).includes('asset:endTitle'));
});

test('folder makes, fills and renames a folder in one tool', async () => {
  await run('folder', { folder: '收纳/盒子' });
  await run('folder', { folder: '收纳', items: [{ kind: 'composition', name: 'teaser' }] });
  await run('folder', { folder: '收纳', to: '整理' });
  const hits = await run('search', { kind: 'composition', folder: '整理' });
  assert.ok(JSON.stringify(hits).includes('teaser'), JSON.stringify(hits).slice(0, 200));
});

// a code element's declared params (add_code's params): each default set as a "param:<name>" prop a keyframe can
// move, and the declaration kept on the element for the Studio's knobs
test('declared params start at their defaults and stay on the element', async () => {
  const c = createContext(jsonProject());
  const params = {
    speed: { type: 'number', label: 'Speed', min: 0, max: 4, step: 0.1, unit: 'x', default: 1.5 },
    mood: { type: 'choice', options: ['calm', 'wild'], default: 'calm' },
  };
  await registry.run('add_code', { composition: 'teaser', id: 'dial', html: '<canvas></canvas>', params }, c);
  const comp = c.project.compiled({ composition: 'teaser' });
  const props = MG.layerProps(MG.layerOf(comp, 'dial')!, 0, comp);
  assert.equal(props['param:speed'], 1.5);
  assert.equal(props['param:mood'], 'calm');
  assert.equal((props.params as typeof params).speed.label, 'Speed');
  await assert.rejects(registry.run('add_code', { composition: 'teaser', id: 'bad', html: '<p></p>', params: { x: { label: 'no type' } } }, c));
});

test('a sound under a composition can be judged as an example, like any element', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media/swell.mp3'), '');
  await run('add_sound', { composition: 'teaser', src: '/media/swell.mp3', at: 1, dur: 2, id: 'swell' });
  await run('mark_example', { composition: 'teaser', scope: 'element', element: 'swell', verdict: 'bad', note: '太突然', still: false });
  assert.ok((await run('list_examples', {})).some((x: any) => x.address === 'teaser/swell'));
});

test('the library lists a composition written in TSX beside the project documents', async () => {
  const local = createContext(jsonProject());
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
