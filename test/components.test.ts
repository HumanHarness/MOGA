// A project's own components (ops/components.ts): written, listed, checked and handed to the stage. No browser; how
// one draws is in component-render.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { tracked } from '../ops/history.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { patchJson } from './patch-json.ts';

const ctx = createContext(tmpProject());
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

test('the retired DOM starter has no operation or alias', async () => {
  assert.ok(!registry.describe().some((op) => op.name === 'new_component'));
  await assert.rejects(run('new_component', { tag: 'hello-card' }), /unknown operation/);
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'components/hello-card')));
});

test('list_components lists a 0.x component beside the packages the project imported', async () => {
  const made = await run('put_component', { tag: 'hello-card', code: RING, schema: RING_SCHEMA });
  assert.deepEqual(made.files, ['components/hello-card/component.js', 'components/hello-card/schema.json']);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'components/hello-card/component.js')));
  const all = await run('list_components', {});
  const mine = all.find((c: any) => c.tag === 'hello-card');
  assert.equal(mine.source, 'project');
  assert.deepEqual(mine.animatable, ['value']);
  assert.equal(all.find((c: any) => c.tag === 'm3e-button').source, 'project');
  const one = await run('list_components', { tag: 'hello-card' });
  assert.equal(one.code, RING);
  assert.equal(one.properties.label.default, 'Done');
});

test('a component started and undone can be started again, and is not listed meanwhile', async () => {
  await run('put_component', { tag: 'undo-card', code: RING, schema: RING_SCHEMA });
  await run('undo', {});
  assert.ok(!(await run('list_components', {})).some((c: any) => c.tag === 'undo-card'));
  const again = await run('put_component', { tag: 'undo-card', code: RING, schema: RING_SCHEMA });
  assert.equal(again.tag, 'undo-card');
});

test('names, schemas and code are checked before they are written', async () => {
  await assert.rejects(run('put_component', { tag: 'card', code: RING, schema: RING_SCHEMA }), /hyphen/);
  await assert.rejects(run('put_component', { tag: 'moga-mine', code: RING, schema: RING_SCHEMA }), /reserved/);
  await assert.rejects(run('put_component', { tag: 'x-y', code: RING }), /does not exist/);
  await assert.rejects(run('put_component', { tag: 'x-y', code: RING, schema: { properties: { a: { type: 'colour' } } } }), /type "colour"/);
  await assert.rejects(
    run('put_component', { tag: 'x-y', code: RING, schema: { properties: { a: { type: 'string', 'x-m3e-animatable': true } } } }),
    /must be a number/,
  );
  await assert.rejects(run('put_component', { tag: 'x-y', code: 'export default class { renderAt(t) { ', schema: RING_SCHEMA }), /does not parse/);
  await assert.rejects(run('put_component', { tag: 'x-y', code: 'export default class extends HTMLElement {}', schema: RING_SCHEMA }), /renderAt/);
  await assert.rejects(run('put_component', { tag: 'x-y', code: 'class A { renderAt() {} }', schema: RING_SCHEMA }), /export default/);
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'components/x-y')));
});

test('put_component check: true checks and builds but writes nothing; a source that does not parse names its line', async () => {
  const checked = await run('put_component', { tag: 'x-check', code: RING, schema: RING_SCHEMA, check: true });
  assert.equal(checked.checked, true);
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'components/x-check')));
  const broken = 'export default class extends HTMLElement {\n  renderAt(t) {\n    return (1 + ;\n  }\n}';
  await assert.rejects(run('put_component', { tag: 'x-check', code: broken, schema: RING_SCHEMA, check: true }), /does not parse: component\.js:3:\d+ /);
  // an existing component is left exactly as it was
  await run('put_component', { tag: 'x-kept', code: RING, schema: RING_SCHEMA });
  const file = path.join(ctx.project.dir, 'components/x-kept/component.js');
  const was = fs.readFileSync(file, 'utf8');
  await run('put_component', { tag: 'x-kept', code: RING.replace('100', '200'), check: true });
  assert.equal(fs.readFileSync(file, 'utf8'), was);
});

test('a project component layer is linted against its schema and keyframes its animatable props', async () => {
  const put = await run('put_component', { tag: 'progress-ring', code: RING, schema: RING_SCHEMA });
  assert.deepEqual(put.usedBy, []);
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
  assert.deepEqual((await run('put_component', { tag: 'progress-ring', code: RING })).usedBy, ['teaser']);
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
  await run('put_component', { tag: 'progress-ring', code: RING.replace("'%'", "' %'") });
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
  await run('put_component', { tag: 'progress-ring', code: code + '// edited\n' });
  const changed = keys().filter((k, n) => k !== before[n]).length;
  assert.ok(changed > 0 && changed < before.length, `${changed} of ${before.length} frames`);
  await run('put_component', { tag: 'progress-ring', code });
  assert.deepEqual(keys(), before);
});

test('a component that does not load is listed with its error; history keeps component files', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'components/broken-one'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'components/broken-one/schema.json'), '{ nope');
  fs.writeFileSync(path.join(ctx.project.dir, 'components/broken-one/component.js'), RING);
  const all = await run('list_components', {});
  assert.match(all.find((c: any) => c.tag === 'broken-one').error, /not JSON/);
  await assert.rejects(run('list_components', { tag: 'broken-one' }), /not JSON/);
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
  const put = await run('put_component', { tag: 'tsx-gauge', file: 'component.tsx', code: TSX, schema: RING_SCHEMA });
  assert.deepEqual(put.files, ['components/tsx-gauge/component.tsx', 'components/tsx-gauge/schema.json']);
  await run('put_asset', { name: 'gauge', asset: { description: 'g', type: 'component', props: { tag: 'tsx-gauge', w: 300, h: 300 } } });
  const mod = ctx.project.assetDoc('gauge').components!['tsx-gauge'].code;
  assert.doesNotMatch(mod, /^import /m, 'imports are bundled in');
  assert.match(mod, /__mogaH\("svg"/, 'JSX makes DOM elements');
  assert.doesNotMatch(mod, /: number/, 'types are stripped');
  assert.equal((await run('read_item', { kind: 'component', name: 'tsx-gauge' })).language, 'tsx');
  assert.ok(tracked(ctx.project).includes('components/tsx-gauge/arc.ts'));
});

test('a source that does not build is refused and the old one kept; one broken on disk is a lint error', async () => {
  const before = fs.readFileSync(path.join(ctx.project.dir, 'components/tsx-gauge/component.tsx'), 'utf8');
  await assert.rejects(
    run('put_component', { tag: 'tsx-gauge', code: TSX.replace('./arc.ts', './nope.ts') }),
    /does not build: components\/tsx-gauge\/component.tsx:1:\d+ Could not resolve/,
  );
  assert.equal(fs.readFileSync(path.join(ctx.project.dir, 'components/tsx-gauge/component.tsx'), 'utf8'), before);
  // a new language replaces the old source
  await run('put_component', { tag: 'tsx-gauge', file: 'component.js', code: RING });
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'components/tsx-gauge/component.tsx')));
  // edited by hand into something that does not build
  fs.writeFileSync(path.join(ctx.project.dir, 'components/tsx-gauge/component.ts'), 'export default class extends HTMLElement { renderAt( }');
  fs.rmSync(path.join(ctx.project.dir, 'components/tsx-gauge/component.js'));
  assert.equal(ctx.project.assetDoc('gauge').components, undefined);
  const issues = (await run('lint', { asset: 'gauge', render: false })).issues;
  assert.ok(issues.some((x: any) => x.rule === 'component/build' && x.element === 'gauge'));
});
