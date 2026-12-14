// The rules on how a component is written (core/component-lint.ts): many params grouped by the visible part of the
// picture they change (component/param-groups, in lint and in put_component's answer), and a part moved by keyframing a
// position attr, which should be its own element (component/moving-part), while a shape's own size is left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { COMPONENT_ERRORS, isPositionAttr, paramGroupFinding, ungroupedParams } from '../core/component-lint.ts';
import { lintDoc } from '../core/lint.ts';
import { compactEdit } from '../mcp/compact.ts';
import type { PropSchema } from '../core/types.ts';
import { patchJson } from './patch-json.ts';

const CODE = `export default class extends HTMLElement {
  renderAt(t, props) {
    this.textContent = props.title;
  }
}
`;
const text = (group?: string): PropSchema => ({ type: 'string', default: '', ...(group ? { 'x-moga-group': group } : {}) });
const card = (groups: (string | undefined)[]) => ({
  title: 'Card',
  description: 'A card',
  properties: Object.fromEntries(groups.map((g, k) => [`p${k}`, text(g)])),
});

test('a component with more than 6 params names the ones with no group; 6 or fewer, or all grouped, is fine', () => {
  assert.deepEqual(ungroupedParams(card([undefined, undefined, undefined, undefined, undefined, undefined])), []);
  assert.deepEqual(ungroupedParams(card(['标题', '标题', '注释', '注释', '整体', '整体', '整体'])), []);
  assert.deepEqual(ungroupedParams(card(['标题', '标题', '注释', undefined, '整体', ' ', '整体'])), ['p3', 'p5']);
  const none = paramGroupFinding('x-card', card(Array(7).fill(undefined)))!;
  assert.equal(none.rule, 'component/param-groups');
  assert.equal(none.message, '<x-card> has 7 params and none has an "x-moga-group": p0, p1, p2, p3, p4, p5, p6');
  const some = paramGroupFinding('x-card', card(['标题', '标题', '注释', undefined, '整体', '整体', undefined]))!;
  assert.equal(some.message, '<x-card> has 7 params and 2 have no "x-moga-group": p3, p6');
});

test('a position attr is told from a shape of its own', () => {
  for (const n of ['x', 'y', 'left', 'top', 'offsetX', 'posY', 'translate', 'translateX', 'badgeOffset', 'shiftY']) assert.ok(isPositionAttr(n), n);
  for (const n of ['width', 'height', 'rotation', 'morph', 'scale', 'size', 'radius', 'progress', 'index', 'axis']) assert.ok(!isPositionAttr(n), n);
  assert.ok(isPositionAttr('badgeX', { type: 'number', 'x-moga-unit': 'px' }));
  assert.ok(!isPositionAttr('badgeX', { type: 'number' }));
});

test('put_component answers which params have no group; a group must be a string', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const loose = await run('put_component', { tag: 'x-card', code: CODE, schema: card(['标题', '标题', undefined, '注释', '注释', '整体', undefined]) });
  assert.deepEqual(
    loose.review.map((r: any) => [r.rule, r.message]),
    [['component/param-groups', '<x-card> has 7 params and 2 have no "x-moga-group": p2, p6']],
  );
  // an outside agent gets it too (MCP answers an edit with only what it needs next)
  assert.deepEqual((compactEdit(loose, undefined, undefined) as any).review, loose.review);
  const grouped = await run('put_component', { tag: 'x-card', schema: card(['标题', '标题', '标题', '注释', '注释', '整体', '整体']) });
  assert.equal(grouped.review, undefined);
  await assert.rejects(
    run('put_component', { tag: 'x-card', schema: { properties: { a: { type: 'string', 'x-moga-group': 3 } } } }),
    /x-moga-group must be a string/,
  );
});

test('lint names ungrouped params once per component, and a keyframed position attr as a part to make its own element', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const schema = card(Array(7).fill(undefined));
  schema.properties.offsetX = { type: 'number', default: 0, 'x-m3e-animatable': true } as PropSchema;
  schema.properties.width = { type: 'number', default: 100, 'x-m3e-animatable': true } as PropSchema;
  await run('put_component', { tag: 'x-card', code: CODE, schema });
  const scene = (await run('get_composition', { name: 'teaser' })).elements.findIndex((s: any) => s.id === 'action');
  const layer = (id: string, anim: unknown[]) => ({
    id,
    type: 'component',
    props: { tag: 'x-card', x: 100, y: 100, w: 400, h: 200, attrs: { offsetX: 0 } },
    anim,
  });
  const patch = [
    { op: 'add', path: `/elements/${scene}/elements/-`, value: layer('slides', [{ prop: 'attr:offsetX', from: 0, to: 300, at: 0, dur: 1 }]) },
    { op: 'add', path: `/elements/${scene}/elements/-`, value: layer('grows', [{ prop: 'attr:width', from: 100, to: 300, at: 0, dur: 1 }]) },
  ];
  await patchJson(run, { name: 'teaser', patch });
  const issues = (await run('lint', { composition: 'teaser', render: false })).issues.filter((x: any) => x.rule.startsWith('component/'));
  const moving = issues.filter((x: any) => x.rule === 'component/moving-part');
  assert.deepEqual(
    moving.map((x: any) => [x.element, x.severity, x.message]),
    [['slides', 'review', '<x-card> moves a part by keyframing attr:offsetX: a part that moves on its own reads better as its own element']],
  );
  assert.match(moving[0].fix, /separate element/);
  // once for x-card however many elements use it, and not for tobs' m3e-button, which came as a package
  const groups = issues.filter((x: any) => x.rule === 'component/param-groups');
  assert.equal(groups.length, 1);
  assert.equal(groups[0].severity, 'review');
  assert.match(groups[0].message, /^<x-card> has 9 params and none has an "x-moga-group": p0, p1, p2, p3, p4, p5, p6, offsetX, width$/);
  // a soft finding is no reason for preview_component to refuse the component
  assert.deepEqual([...COMPONENT_ERRORS].sort(), ['component/build', 'component/prop', 'component/unknown']);
});

test("the sample's m3e-shape keyframes its width, height and rotation, and is not a moving part", () => {
  const ctx = createContext(tmpProject('sample'));
  const components = ctx.project.components();
  const names = ctx.project.list('compositions').filter((n) => /"attr:(width|height|rotation)"/.test(JSON.stringify(ctx.project.get('compositions', n))));
  assert.ok(names.length >= 3, names.join(', '));
  for (const name of names) {
    const issues = lintDoc(ctx.project.compiled({ composition: name }), { components, flight: false });
    assert.deepEqual(
      issues.filter((x) => x.rule === 'component/moving-part'),
      [],
      name,
    );
  }
});

test("industrial-ui's larger components group every param", () => {
  for (const tag of ['wide-title', 'hud-chrome', 'section-head']) {
    const schema = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../examples/industrial-ui/components', tag, 'schema.json'), 'utf8'));
    assert.deepEqual(ungroupedParams(schema), [], tag);
  }
});
