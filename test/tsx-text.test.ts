// Which text a double click on the frame edits in place (core/tsx-text.ts, #1720).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textAt } from '../core/tsx-text.ts';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';

const el = (id: string, tag: string, attrs: Record<string, string> = {}, children: TsxEl[] = []): TsxEl => ({ id, tag, attrs, children });
const tree = (root: TsxEl[], definitions?: TsxTree['definitions']): TsxTree => ({
  $tsx: 1,
  tops: [],
  form: 'value',
  root: [el('comp', 'Composition', { duration: '{4}', fps: '{30}' }, root)],
  ...(definitions ? { definitions } : {}),
});

test('a text of the composition: its own words, addressed by its id', () => {
  const t = tree([el('card', 'Group', {}, [el('title', 'Text', { text: '"你好"' })])]);
  assert.deepEqual(textAt(t, ['title', 'card'], 'title'), { layer: '', node: 'title', attr: 'text', text: '你好' });
  // the group around it is not a text: the double click goes into it as before
  assert.equal(textAt(t, ['title', 'card'], 'card'), null);
  // a target that is not under the point
  assert.equal(textAt(t, ['title', 'card'], 'other'), null);
});

test('a text worked out by an expression is refused with why', () => {
  const t = tree([el('title', 'Text', { text: '{`第 ${n} 天`}' })]);
  assert.deepEqual(textAt(t, ['title'], 'title'), { why: 'expression' });
});

test('a text with keyframes: its keyframes come along, so the edit sets the one at the playhead', () => {
  const t = tree([el('title', 'Text', { text: '{[{ at: 0, value: "一" }, { at: 1, value: "二" }]}' })]);
  const r = textAt(t, ['title'], 'title');
  assert.ok(r && 'stops' in r);
  assert.deepEqual(
    r.stops?.map((s) => s.value),
    ['一', '二'],
  );
});

test("a layer's text node, through its layer, whether the layer or the node was picked", () => {
  const t = tree([el('badge', 'Layer', {}, [el('bg', 'Rect'), el('label', 'Text', { text: '"New"' })])]);
  const want = { layer: 'badge', node: 'label', attr: 'text', text: 'New' };
  assert.deepEqual(textAt(t, ['label', 'badge'], 'badge'), want);
  assert.deepEqual(textAt(t, ['label', 'badge'], 'label'), want);
  // the layer's shape, not its text, was drawn there
  assert.equal(textAt(t, ['bg', 'badge'], 'badge'), null);
});

test('a placed component: the string input its text is drawn from, its default when the placement does not set it', () => {
  const def = {
    file: 'components/title-card.tsx',
    revision: '1',
    inputs: { title: { type: 'string' as const, default: '标题' }, size: { type: 'number' as const } },
    root: el('root', 'Group', {}, [el('real', 'Text', { text: '{title}' }), el('fixed', 'Text', { text: '"MOGA"' })]),
    source: '',
    lines: [],
    lets: [],
    callers: [],
  };
  const set = tree([el('intro', 'TitleCard', { title: '"开场"' })], { TitleCard: def });
  assert.deepEqual(textAt(set, ['real', 'root', 'intro'], 'intro'), { layer: '', node: 'intro', attr: 'title', text: '开场' });
  const unset = tree([el('intro', 'TitleCard')], { TitleCard: def });
  assert.deepEqual(textAt(unset, ['real', 'root', 'intro'], 'intro'), { layer: '', node: 'intro', attr: 'title', text: '标题' });
  // a text written inside the component is the component's own
  assert.deepEqual(textAt(set, ['fixed', 'root', 'intro'], 'intro'), { why: 'component' });
});
