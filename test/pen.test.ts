import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchor, inLayer, pathAttrs } from '../core/pen.ts';
import { editTop, graphOf } from '../core/node-edits.ts';
import { convertPath } from '../core/path-convert.ts';
import { printTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsxSources } from '../ops/tsx-compile.ts';

const composition = (children = '') =>
  parseTsx(`export default (<Composition id="test" width={640} height={480} duration={3} fps={30}>${children}</Composition>);`);
async function check(text: string) {
  const result = await compileTsxSources('test.tsx', { 'test.tsx': text });
  assert.ok(result.composition, JSON.stringify(result.diagnostics));
}

test('the picked layer takes anchors and handles in its own coordinates', () => {
  assert.deepEqual(inLayer([anchor([40, 80], 0, 12)], [0, 2, -2, 0, 60, 40], [15, 5]), [anchor([5, 5], 6, 0)]);
});

test('the pen places corners, symmetric handles, a broken handle and a constrained handle', () => {
  assert.deepEqual(anchor([20, 30], 5, 10), { point: [20, 30], incoming: [15, 20], outgoing: [25, 40] });
  assert.deepEqual(anchor([20, 30], 5, 10, true).incoming, [20, 30]);
  assert.equal(anchor([20, 30], 10, 1, false, true).outgoing[1], 30);
  const attrs = pathAttrs([anchor([20, 30]), anchor([120, 50])], false);
  assert.equal(attrs.x, '{70}');
  assert.equal(attrs.y, '{40}');
  assert.equal(attrs.d, '"M-50 -10 C-50 -10 50 10 50 10"');
});

for (const closed of [false, true])
  test(`one pen edit makes a wired layer at the playhead, closed=${closed}`, async () => {
    const tree = composition();
    const attrs = pathAttrs([anchor([10, 20], 30, 0), anchor([80, 90]), anchor([100, 50], 10, 10)], closed);
    assert.equal('fill' in attrs, closed);
    assert.equal('strokeWidth' in attrs, !closed);
    assert.equal(attrs.d.split('C').length, closed ? 4 : 3);
    assert.equal(attrs.d.endsWith('Z"'), closed);
    const r = editTop(tree.root[0]!, { edit: 'add', node: { tag: 'Path', id: 'path', attrs: { ...attrs, start: '{1}' } } });
    assert.ok(r.ok);
    const layer = r.layer.children[0]!;
    assert.equal(layer.attrs.start, '{1}');
    assert.deepEqual(graphOf(layer).drawn, ['outline']);
    await check(printTree({ ...tree, root: [r.layer] }));
  });

for (const tag of ['Star', 'Polygon', 'Ellipse', 'Rect'])
  test('convert ' + tag + ' in place', async () => {
    const tree = composition(
      `<Layer id="l"><${tag} id="a" x={20} fill="#123456" ${tag === 'Rect' ? 'radius={12}' : ''}/><Draw id="d" in={[ref('a')]}/><Output id="o" in={ref('d')}/></Layer>`,
    );
    const result = convertPath(tree, 'l/a');
    const layer = result.root[0]!.children[0]!;
    const path = layer.children[0]!;
    assert.equal(path.tag, 'Path');
    assert.equal(path.attrs.x, '{20}');
    assert.equal(path.attrs.fill, '"#123456"');
    assert.match(path.attrs.d!, /^"M.*Z"$/);
    assert.deepEqual(graphOf(layer).drawn, ['a']);
    await check(printTree(result));
  });

test('conversion cannot silently drop animated geometry', () => {
  const tree = composition('<Rect id="a" w={(t)=>t*20}/>');
  assert.throws(() => convertPath(tree, 'a'), /constant/);
  assert.equal(tree.root[0]!.children[0]!.tag, 'Rect');
});
