// A project's own components (ops/components.ts): written, listed, checked and handed to the stage. No browser; how
// one draws is in component-render.test.ts and component-pages.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildError, checkTag, checkSchema, checkSource } from '../ops/components.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { seedComponent, jsonProject } from './helpers.ts';
import { tracked } from '../ops/history.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { patchJson } from './patch-json.ts';

const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const rules = async () => (await run('lint', { composition: 'teaser', render: false })).issues.map((x: any) => `${x.rule} ${x.message}`);

const RING = `export default class extends HTMLElement {
  renderAt(t, props) {
    this.textContent = Math.round(props.value * 100) + '%';
    this.style.color = props.color;
  }
}
`;
const RING_SCHEMA = {
  title: 'Progress ring',
  description: 'A ring that fills to a value',
  properties: {
    value: { type: 'number', default: 0, minimum: 0, maximum: 1, 'x-m3e-animatable': true },
    label: { type: 'string', default: 'Done', 'x-m3e-text': true },
    tone: { type: 'string', default: 'primary', enum: ['primary', 'tertiary'] },
    color: { type: 'string', default: '{md.sys.color.primary}' },
  },
};

test('the retired DOM operations have no aliases', async () => {
  for (const name of ['new_component', 'put_component', 'list_components', 'preview_component']) {
    assert.ok(!registry.describe().some((op) => op.name === name));
    await assert.rejects(run(name, { tag: 'hello-card', code: RING, schema: RING_SCHEMA }), /unknown operation/);
  }
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'components/hello-card')));
});

test('search, lookup and read_item distinguish TSX definitions by their exact import', async () => {
  const dir = jsonProject();
  const project = createContext(dir);
  const call = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, project);
  const sources = ['../components/star-card.tsx', '@example/kit/star-card.tsx'];
  for (const [i, file] of ['components/star-card.tsx', 'packages/@example/kit/star-card.tsx'].entries()) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(
      path.join(dir, file),
      `export const params = { glowTest: { type: 'number', default: ${i} } };
export default function StarCard() { return <Rect />; }`,
    );
  }
  const hits = await call('search', { kind: 'component', q: 'glowTest' });
  assert.deepEqual(hits.map((h: any) => h.from).sort(), sources.slice().sort());
  const cards = await call('browse', { kind: ['component'] });
  assert.deepEqual(
    cards.items
      .map((row: any) => row.name)
      .filter((name: string) => name.endsWith('.tsx'))
      .sort(),
    sources.slice().sort(),
  );
  assert.ok(cards.items.some((row: any) => row.name === 'm3e-button'));
  for (const hit of hits) {
    const i = sources.indexOf(hit.from);
    assert.equal(hit.tag, 'StarCard');
    assert.equal(hit.params.glowTest.default, i);
    assert.equal(hit.name, hit.from);
    assert.equal(hit.ref, 'component:' + hit.from);
    const item = await call('read_item', { kind: 'component', name: hit.name });
    assert.equal(item.language, 'tsx');
    assert.ok(item.text.includes('default: ' + i));
    assert.equal((await call('lookup', { ref: hit.ref })).detail.params.glowTest.default, i);
  }
  for (const name of ['../components/../components/star-card.tsx', '@example/kit/missing.tsx', 'constructor'])
    for (const op of ['still', 'look']) await assert.rejects(call(op, { component: name, t: [1] }), /unknown component/);
  await assert.rejects(call('look', { component: sources[0], attrs: { unknown: 1 } }), /unknown component parameter/);
  for (const name of ['../moga.json', '../components/../moga.json', '/etc/hosts']) await assert.rejects(call('read_item', { kind: 'component', name }));
});

test('search lists a 0.x component beside the packages the project imported', async () => {
  seedComponent(ctx.project.dir, { tag: 'hello-card', code: RING, schema: RING_SCHEMA });
  const made = await run('read_item', { kind: 'component', name: 'hello-card' });
  assert.deepEqual(made.files, ['components/hello-card/component.js', 'components/hello-card/schema.json']);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'components/hello-card/component.js')));
  const all = await run('search', { kind: 'component' });
  const mine = all.find((c: any) => c.tag === 'hello-card');
  assert.equal(mine.source, 'project');
  assert.deepEqual(mine.animatable, ['value']);
  assert.equal(all.find((c: any) => c.tag === 'm3e-button').source, 'project');
  const one = await run('read_item', { kind: 'component', name: 'hello-card' });
  assert.equal(one.text, RING);
  assert.equal(one.schema.properties.label.default, 'Done');
});

test('an imported component can be undone and imported again', async () => {
  const { file } = await run('pack_component', { tag: 'hello-card', version: '1.0.0', preview: false });
  const load = () => run('import_package', { path: file, as: 'undo-card' });
  await load();
  await run('undo', {});
  assert.ok(!(await run('search', { kind: 'component' })).some((c: any) => c.tag === 'undo-card'));
  const keep = path.join(ctx.project.dir, 'components/undo-card/local.txt');
  fs.mkdirSync(path.dirname(keep), { recursive: true });
  fs.writeFileSync(keep, 'local');
  await assert.rejects(load(), /project's own/);
  assert.equal(fs.readFileSync(keep, 'utf8'), 'local');
  fs.rmSync(keep);
  await load();
  assert.equal((await run('read_item', { kind: 'component', name: 'undo-card' })).name, 'undo-card');
});

test('invalid 0.x component names, schemas and scripts are diagnosed', () => {
  assert.throws(() => checkTag('card'), /hyphen/);
  assert.throws(() => checkTag('moga-mine'), /reserved/);
  assert.throws(() => checkSchema('x-y', { properties: { a: { type: 'colour' } } }), /type "colour"/);
  assert.throws(() => checkSchema('x-y', { properties: { a: { type: 'string', 'x-m3e-animatable': true } } }), /must be a number/);
  const check = (code: string) => checkSource('x-y', 'component.js', code);
  assert.throws(() => check('export default class { renderAt(t) { '), /does not parse: component\.js:1:\d+/);
  assert.throws(() => check('export default class extends HTMLElement {}'), /renderAt/);
  assert.throws(() => check('class A { renderAt() {} }'), /export default/);
});

test('a project component layer is linted against its schema and keyframes its animatable props', async () => {
  seedComponent(ctx.project.dir, { tag: 'progress-ring', code: RING, schema: RING_SCHEMA });
  const scene = (await run('get_composition', { name: 'teaser' })).elements.findIndex((s: any) => s.id === 'action');
  const layer = { id: 'ring', type: 'component', props: { tag: 'progress-ring', x: 1500, y: 200, w: 200, h: 200, attrs: { tone: 'loud', size: 3 } } };
  const add = () => patchJson(run, { name: 'teaser', patch: [{ op: 'add', path: `/elements/${scene}/elements/-`, value: layer }] });
  // an attr the schema lacks is refused when it is set, naming the ones it has
  await assert.rejects(add(), /ring: component progress-ring has no attr "size": its attrs are value, label, tone, color/);
  delete (layer.props.attrs as Record<string, unknown>).size;
  await add();
  const bad = await rules();
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('loud')));
  await run('set_props', { composition: 'teaser', layer: 'ring', props: { attrs: { tone: 'tertiary', label: 'Go' } } });
  await run('set_keyframe', {
    composition: 'teaser',
    layer: 'ring',
    prop: 'attr:value',
    at: 0.2,
    from: 0,
    to: 1,
    ease: '{video.motion.ease.shift}',
  });
  assert.deepEqual(
    (await rules()).filter((m: string) => m.startsWith('component/')),
    [],
  );
  // a double click on the layer opens the component's source, not the layer's JSON
  const opened = await run('read_item', { kind: 'layer', name: 'teaser#action#ring' });
  assert.equal(opened.kind, 'component');
  assert.equal(opened.text, RING);
  assert.equal(opened.path, 'components/progress-ring/component.js');
  // the words in it are words to translate
  assert.ok((await run('list_strings', { lang: 'en' })).some((x: any) => x.source === 'Go'));
});

test('the stage doc carries the project components it uses, and no others', async () => {
  const doc = ctx.project.stageDoc('teaser');
  assert.deepEqual(Object.keys(doc.components ?? {}).sort(), ['m3e-button', 'progress-ring']); // the teaser's CTA is @m3e/button
  const ring = doc.components!['progress-ring'];
  assert.equal(ring.code, RING);
  assert.match(ring.v, /^[0-9a-f]{10}$/);
  assert.deepEqual(ring.props.value, { type: 'number', default: 0 });
  // a new version of the code is a new version on the stage
  seedComponent(ctx.project.dir, { tag: 'progress-ring', code: RING.replace("'%'", "' %'") });
  assert.notEqual(ctx.project.stageDoc('teaser').components!['progress-ring'].v, ring.v);
  assert.equal(ctx.project.assetDoc('botCard').components, undefined);
});

test('a frame drawn by a project component is drawn again once its code changes, and only such a frame', async () => {
  const keys = () => {
    const c = ctx.project.compiled({ composition: 'teaser' });
    return frameKeys(
      c,
      Array.from({ length: c.frames }, (_, n) => n),
      { scale: 1, quality: 90, dir: ctx.project.dir },
    );
  };
  const before = keys();
  assert.deepEqual(keys(), before);
  const { code } = ctx.project.stageDoc('teaser').components!['progress-ring'];
  seedComponent(ctx.project.dir, { tag: 'progress-ring', code: code + '// edited\n' });
  const changed = keys().filter((k, n) => k !== before[n]).length;
  assert.ok(changed > 0 && changed < before.length, `${changed} of ${before.length} frames`);
  seedComponent(ctx.project.dir, { tag: 'progress-ring', code });
  assert.deepEqual(keys(), before);
});

test('a component that does not load is listed with its error; history keeps component files', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'components/broken-one'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'components/broken-one/schema.json'), '{ nope');
  fs.writeFileSync(path.join(ctx.project.dir, 'components/broken-one/component.js'), RING);
  const all = await run('search', { kind: 'component' });
  assert.match(all.find((c: any) => c.tag === 'broken-one').error, /not JSON/);
  await assert.rejects(run('read_item', { kind: 'component', name: 'broken-one' }), /not JSON/);
  assert.ok(tracked(ctx.project).includes('components/progress-ring/component.js'));
  assert.ok(tracked(ctx.project).includes('components/progress-ring/schema.json'));
});

const TSX = `import { arc } from './arc.ts';
type Props = { value: number; color: string };
export default class Gauge extends HTMLElement {
  private svg?: SVGSVGElement;
  renderAt(t: number, props: Props) {
    if (!this.svg) {
      this.svg = (<svg viewBox="0 0 100 100" style={{ width: '100%' }}><path class="arc" /></svg>) as SVGSVGElement;
      this.append(this.svg);
    }
    this.svg.querySelector('path')!.setAttribute('d', arc(props.value));
    this.svg.querySelector('path')!.setAttribute('stroke', props.color);
  }
}
`;
const ARC = `export const arc = (v: number) => \`M 50 10 A 40 40 0 \${v > 0.5 ? 1 : 0} 1 \${50 + 40 * Math.sin(v * 2 * Math.PI)} \${50 - 40 * Math.cos(v * 2 * Math.PI)}\`;\n`;

test('a component in TSX with its own imports is bundled into one module for the stage', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'components/tsx-gauge'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'components/tsx-gauge/arc.ts'), ARC);
  seedComponent(ctx.project.dir, { tag: 'tsx-gauge', file: 'component.tsx', code: TSX, schema: RING_SCHEMA });
  const put = await run('read_item', { kind: 'component', name: 'tsx-gauge' });
  assert.deepEqual(put.files, ['components/tsx-gauge/component.tsx', 'components/tsx-gauge/schema.json']);
  await run('put_asset', { name: 'gauge', asset: { description: 'g', type: 'component', props: { tag: 'tsx-gauge', w: 300, h: 300 } } });
  const mod = ctx.project.assetDoc('gauge').components!['tsx-gauge'].code;
  assert.doesNotMatch(mod, /^import /m, 'imports are bundled in');
  assert.match(mod, /__mogaH\("svg"/, 'JSX makes DOM elements');
  assert.doesNotMatch(mod, /: number/, 'types are stripped');
  assert.equal((await run('read_item', { kind: 'component', name: 'tsx-gauge' })).language, 'tsx');
  assert.ok(tracked(ctx.project).includes('components/tsx-gauge/arc.ts'));
});

test('a broken component on disk is a lint error', async () => {
  const f = path.join(ctx.project.dir, 'components/tsx-gauge/component.tsx');
  fs.writeFileSync(f, TSX.replace('./arc.ts', './nope.ts'));
  assert.match(buildError(ctx.project.dir, 'tsx-gauge') ?? '', /does not build: components\/tsx-gauge\/component.tsx:1:\d+ Could not resolve/);
  fs.rmSync(f);
  // edited by hand into something that does not build
  fs.writeFileSync(path.join(ctx.project.dir, 'components/tsx-gauge/component.ts'), 'export default class extends HTMLElement { renderAt( }');
  assert.equal(ctx.project.assetDoc('gauge').components, undefined);
  const issues = (await run('lint', { asset: 'gauge', render: false })).issues;
  assert.ok(issues.some((x: any) => x.rule === 'component/build' && x.element === 'gauge'));
});
