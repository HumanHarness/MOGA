// The rules on how a component is written (core/component-lint.ts): many params grouped by the visible part of the
// picture they change (component/param-groups, in lint), and a part moved by keyframing a
// position attr, which should be its own element (component/moving-part), while a shape's own size is left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { isPositionAttr, paramGroupFinding, ungroupedParams } from '../core/component-lint.ts';
import { lintDoc } from '../core/lint.ts';
import { checkSchema } from '../ops/components.ts';
import type { PropSchema } from '../core/types.ts';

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

test('schemas name ungrouped params and reject a non-string group', () => {
  const loose = paramGroupFinding('x-card', card(['标题', '标题', undefined, '注释', '注释', '整体', undefined]));
  assert.equal(loose?.message, '<x-card> has 7 params and 2 have no "x-moga-group": p2, p6');
  assert.equal(paramGroupFinding('x-card', card(['标题', '标题', '标题', '注释', '注释', '整体', '整体'])), null);
  assert.throws(() => checkSchema('x-card', { properties: { a: { type: 'string', 'x-moga-group': 3 } } }), /x-moga-group must be a string/);
});

test("the sample's m3e-shape keyframes its width, height and rotation, and is not a moving part", () => {
  const ctx = createContext(jsonProject('sample'));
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
