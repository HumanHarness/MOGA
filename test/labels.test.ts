// Colour labels and composition icons: a composition takes a label and an icon when it is made
// or later (set_label), an inline composition its own; the Studio reads them from info, browse and timeline, and lint
// catches one that is not on the list. The Studio's copy of the lists (studio/ui/labels.ts) stays the same as core's.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { COMPOSITION_ICONS, ITEM_LOOK, KIND_LABEL, LABELS, MEDIA_LOOK, NEUTRAL_TAGS, TAG_KIND, componentLook } from '../core/labels.ts';
import { labelRows, type Labelled } from '../ops/labels.ts';
import { metaOf, withMeta } from '../ops/tsx-meta.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { seedComponent, legacyComponent, jsonProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test('a composition takes a label and an icon when it is made, and the Studio reads them back', async () => {
  const c = await run('new_composition', { name: 'promo', label: 'green', icon: 'rocket' });
  assert.equal(c.meta.label, 'green');
  assert.equal(c.meta.icon, 'rocket');
  const info = (await run('info', {})).compositions.find((x: any) => x.name === 'promo');
  assert.deepEqual([info.label, info.icon], ['green', 'rocket']);
  const row = (await run('browse', {})).items.find((r: any) => r.kind === 'composition' && r.name === 'promo');
  assert.deepEqual([row.label, row.icon], ['green', 'rocket']);
  await assert.rejects(run('new_composition', { name: 'x', label: 'orange' }), /label/);
});

test('a composition whose meta is written as a formatter leaves it keeps its title, and takes a label', async () => {
  const f = path.join(ctx.project.dir, 'compositions/written.tsx');
  const film = (meta: string) =>
    `export const meta = ${meta};\n\nexport default <Composition id="written" width={100} height={100} fps={30} duration={1} />;\n`;
  const written = film("{\n  // for the shop\n  title: 'It\\'s on',\n  icon: \"rocket\",\n}");
  fs.writeFileSync(f, written);
  const row = (await run('info', {})).compositions.find((r: any) => r.name === 'written');
  assert.deepEqual([row.title, row.icon], ["It's on", 'rocket']);
  fs.rmSync(f);
  assert.deepEqual(metaOf(withMeta(parseTsx(written), { label: 'green' })), { title: "It's on", icon: 'rocket', label: 'green' });
  // what is worked out is not read, so not written over either
  assert.throws(() => withMeta(parseTsx(film("{ title: 'a' + 'b' }")), { label: 'green' }), /change it in the file/);
});

test('set_label changes, keeps and takes away a label and an icon; unset ones read as blue and layers', async () => {
  await run('new_composition', { name: 'plain' });
  assert.deepEqual(
    ((await run('info', {})).compositions as any[]).filter((x) => x.name === 'plain').map((x) => [x.label, x.icon]),
    [['blue', 'layers']],
  );
  assert.deepEqual(await run('set_label', { composition: 'plain', label: 'red' }), { composition: 'plain', label: 'red', icon: null });
  assert.deepEqual(await run('set_label', { composition: 'plain', icon: 'clapperboard' }), { composition: 'plain', label: 'red', icon: 'clapperboard' });
  assert.deepEqual(await run('set_label', { composition: 'plain', label: null }), { composition: 'plain', label: null, icon: 'clapperboard' });
  const libraryIcon = async () => (await run('browse', {})).items.find((r: any) => r.kind === 'composition' && r.name === 'plain').icon;
  assert.equal(await libraryIcon(), 'clapperboard');
  await run('set_label', { composition: 'plain', icon: null });
  assert.equal(await libraryIcon(), 'layers');
  await assert.rejects(run('set_label', { composition: 'plain' }), /label, an icon/);
  await assert.rejects(run('set_label', { composition: 'plain', icon: 'cat' }), /icon/);
});

test('track compositions default to the timeline icon in info and browse, respecting explicit icons', async () => {
  const name = 'cut';
  await run('put_composition', {
    name,
    composition: {
      version: 2,
      meta: { width: 1280, height: 720, fps: 30, duration: 4 },
      timeline: 'tracks',
      tracks: [{ id: 'v1' }],
      elements: [],
    },
  });
  const check = async (icon: string) => {
    assert.equal((await run('info', {})).compositions.find((r: any) => r.name === name).icon, icon);
    assert.equal((await run('browse', {})).items.find((r: any) => r.kind === 'composition' && r.name === name).icon, icon);
  };
  await check('track-composition');
  await run('set_label', { composition: name, icon: 'layers' });
  await check('layers');
  await run('set_label', { composition: name, icon: null });
  await check('track-composition');
});

test('an inline composition takes its own label and icon, shown on the timeline', async () => {
  const tl0 = await run('timeline', { composition: 'teaser' });
  const inline = tl0.compositions[0];
  assert.ok(inline, 'the sample teaser has inline compositions');
  assert.deepEqual([inline.label, inline.icon], ['blue', 'layers']);
  await run('set_label', { composition: 'teaser', element: inline.id, label: 'pink', icon: 'party-popper' });
  const tl = await run('timeline', { composition: 'teaser' });
  const after = tl.compositions.find((g: any) => g.id === inline.id);
  assert.deepEqual([after.label, after.icon], ['pink', 'party-popper']);
  await assert.rejects(run('set_label', { composition: 'teaser', element: 'nope', label: 'red' }), /no composition nested inline/);
});

test('lint names a label or icon that is not on the list', async () => {
  const doc = await run('get_composition', { name: 'plain' });
  await run('put_composition', { name: 'odd', composition: { ...doc, meta: { ...doc.meta, label: 'orange', icon: 'cat' } } });
  const issues = (await run('lint', { composition: 'odd', render: false })).issues.filter((x: any) => x.rule === 'composition/label');
  assert.equal(issues.length, 2);
});

test("the Studio's copy of the lists is core's", () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '../studio/ui/labels.ts'), 'utf8');
  const list = (name: string) =>
    JSON.parse(
      src
        .match(new RegExp(`export const ${name} = (\\[[^\\]]*\\])`))![1]!
        .replace(/'/g, '"')
        .replace(/,\s*\]/, ']'),
    );
  assert.deepEqual(list('LABELS'), [...LABELS]);
  assert.deepEqual(list('COMPOSITION_ICONS'), [...COMPOSITION_ICONS]);
  const map = (name: string) => {
    const body = src.slice(src.indexOf(`export const ${name}`), src.indexOf('\n};', src.indexOf(`export const ${name}`)));
    return Object.fromEntries([...body.matchAll(/^  (\w+): '(\w+)',$/gm)].map((m) => [m[1], m[2]]));
  };
  assert.deepEqual({ ...map('KIND_LABEL'), composition: 'blue' }, KIND_LABEL);
  assert.deepEqual(map('TAG_KIND'), TAG_KIND);
  assert.deepEqual(list('NEUTRAL_TAGS'), [...NEUTRAL_TAGS]);
  // and the Marketplace's looks for what a package holds
  const look = (name: string) =>
    JSON.parse(
      src
        .match(new RegExp(`export const ${name} = (\\{[^;]*?\\n\\}) as const`))![1]!
        .replace(/'/g, '"')
        .replace(/([{,]\s*)([\w]+):/g, '$1"$2":')
        .replace(/,(\s*[}\]])/g, '$1'),
    );
  assert.deepEqual(look('ITEM_LOOK'), ITEM_LOOK);
  assert.deepEqual(look('MEDIA_LOOK'), MEDIA_LOOK);
});

test('every TSX tag the timeline colours by takes a kind that has a colour, and none is also drawn neutral', () => {
  for (const [tag, kind] of Object.entries(TAG_KIND)) assert.ok(KIND_LABEL[kind], `${tag} -> ${kind}`);
  for (const tag of NEUTRAL_TAGS) assert.equal(TAG_KIND[tag], undefined, tag);
  // the tags a converted project's rows carry (examples/sample's el-ch1, el-outro) each have a colour
  assert.deepEqual(
    ['Text', 'Rect', 'Morph', 'Video', 'Audio', 'Image'].map((t) => KIND_LABEL[TAG_KIND[t]!]),
    ['purple', 'amber', 'amber', 'clay', 'pink', 'green'],
  );
});

test("a component's chip: its schema's label and icon, else teal and the component mark, round the wheel in a pack", () => {
  assert.deepEqual(componentLook({ 'x-moga-label': 'amber', 'x-moga-icon': 'zap' }, 3), { label: 'amber', icon: 'zap' });
  assert.deepEqual(componentLook({ 'x-moga-label': 'orange', 'x-moga-icon': 'cat' }), { label: 'teal', icon: 'component' });
  assert.deepEqual(
    [0, 1, 2, 7].map((k) => componentLook({}, k).label),
    ['teal', 'blue', 'purple', 'teal'],
  );
  assert.ok(!Object.values(ITEM_LOOK).some((l) => (l.label as string) === 'red'), 'red stays a judgement, never a kind');
});

test('a component row in the library takes its own label and icon', async () => {
  seedComponent(ctx.project.dir, { ...legacyComponent, tag: 'pulse-dot' });
  const f = path.join(ctx.project.dir, 'components', 'pulse-dot', 'schema.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), 'x-moga-label': 'pink', 'x-moga-icon': 'heart' }));
  const [row] = labelRows([{ kind: 'component', name: 'pulse-dot' } as Labelled & { kind: string; name: string }], ctx.project, []);
  assert.deepEqual([row!.label, row!.icon], ['pink', 'heart']);
});

test('a Noise is coloured on the timeline as the code it is drawn by, as a Shader is', () => {
  assert.equal(TAG_KIND.Noise, 'code');
  assert.equal(TAG_KIND.Noise, TAG_KIND.Shader);
});
