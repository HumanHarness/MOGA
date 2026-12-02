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

test('new_component starts a working component that list_components lists beside the kit', async () => {
  const made = await run('new_component', { tag: 'hello-card', description: 'A greeting' });
  assert.deepEqual(made.files, ['components/hello-card/component.js', 'components/hello-card/schema.json']);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'components/hello-card/component.js')));
  const all = await run('list_components', {});
  const mine = all.find((c: any) => c.tag === 'hello-card');
  assert.equal(mine.source, 'project');
  assert.deepEqual(mine.animatable, ['progress']);
  assert.equal(all.find((c: any) => c.tag === 'm3e-button').source, 'kit');
  const one = await run('list_components', { tag: 'hello-card' });
  assert.match(one.code, /renderAt\(t, props, ctx\)/);
  assert.equal(one.properties.label.default, 'Hello');
  await assert.rejects(run('new_component', { tag: 'hello-card' }), /exists already/);
});

test('names, schemas and code are checked before they are written', async () => {
  await assert.rejects(run('new_component', { tag: 'card' }), /hyphen/);
  await assert.rejects(run('new_component', { tag: 'm3e-mine' }), /reserved/);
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

test('a project component layer is linted against its schema and keyframes its animatable props', async () => {
  const put = await run('put_component', { tag: 'progress-ring', code: RING, schema: RING_SCHEMA });
  assert.deepEqual(put.usedBy, []);
  const scene = (await run('get_composition', { name: 'teaser' })).scenes.findIndex((s: any) => s.id === 'action');
  const layer = { id: 'ring', type: 'component', props: { tag: 'progress-ring', x: 1500, y: 200, w: 200, h: 200, attrs: { tone: 'loud', size: 3 } } };
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'add', path: `/scenes/${scene}/layers/-`, value: layer }] });
  const bad = await rules();
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('loud')));
  assert.ok(bad.some((m: string) => m.startsWith('component/prop') && m.includes('no prop "size"')));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ring', props: { attrs: { tone: 'tertiary', label: 'Go' } } });
  await run('set_keyframe', {
    composition: 'teaser',
    scene: 'action',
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
  // the words in it are words to translate, like a kit component's
  assert.ok((await run('list_strings', { lang: 'en' })).some((x: any) => x.source === 'Go'));
});

test('the stage doc carries the project components it uses, and no others', async () => {
  const doc = ctx.project.stageDoc('teaser');
  assert.deepEqual(Object.keys(doc.components ?? {}), ['progress-ring']);
  const ring = doc.components!['progress-ring'];
  assert.equal(ring.code, RING);
  assert.match(ring.v, /^[0-9a-f]{10}$/);
  assert.deepEqual(ring.props.value, { type: 'number', default: 0 });
  // a new version of the code is a new version on the stage
  await run('put_component', { tag: 'progress-ring', code: RING.replace("'%'", "' %'") });
  assert.notEqual(ctx.project.stageDoc('teaser').components!['progress-ring'].v, ring.v);
  assert.equal(ctx.project.assetDoc('botCard').components, undefined);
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
