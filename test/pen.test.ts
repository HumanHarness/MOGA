import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchor, defaultPen, inLayer, pathAttrs, shapeAttrs, shapeBounds, type ShapeTag } from '../core/pen.ts';
import { broken, editTop, graphOf } from '../core/node-edits.ts';
import { convertPath } from '../core/path-convert.ts';
import { printTree } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsxSources } from '../ops/tsx-compile.ts';
import { blendOutline, lifted, movePart, onCurve, readOutline, splitAt, toggleAnchor, writeOutline } from '../core/pen-edit.ts';
import { penTarget, paintTrack, penClock, pickedPath } from '../studio/features/pen-target.ts';
import { newId } from '../studio/features/graph-gesture.ts';
import { valueOf } from '../core/tsx-values.ts';
import { tsxParams } from '../studio/features/tsx-keys.ts';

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

test('open paths keep the chosen stroke and a closed path can use either paint or both', async () => {
  const points = [anchor([0, 0]), anchor([100, 10]), anchor([80, 60])];
  const style = { ...defaultPen, fill: '#ccaa55', stroke: '#336699', strokeWidth: 2.5 };
  for (const closed of [false, true])
    for (const mode of ['both', 'stroke', 'fill']) {
      const attrs = pathAttrs(points, closed, { ...style, strokeOn: mode !== 'fill', fillOn: mode !== 'stroke' });
      assert.equal(attrs.fill, closed && mode !== 'stroke' ? '"#ccaa55"' : undefined);
      assert.equal(attrs.stroke, !closed || mode !== 'fill' ? '"#336699"' : undefined);
      assert.equal(attrs.strokeWidth, !closed || mode !== 'fill' ? '{2.5}' : undefined);
      const tree = composition();
      const r = editTop(tree.root[0]!, { edit: 'add', node: { tag: 'Path', id: 'path', attrs } });
      assert.ok(r.ok);
      await check(printTree({ ...tree, root: [r.layer] }));
    }
});

for (const closed of [false, true])
  test(`one pen edit makes a wired layer at the playhead, closed=${closed}`, async () => {
    const tree = composition();
    const attrs = pathAttrs([anchor([10, 20], 30, 0), anchor([80, 90]), anchor([100, 50], 10, 10)], closed);
    assert.equal('fill' in attrs, closed);
    assert.equal(attrs.strokeWidth, '{4}');
    assert.equal(attrs.stroke, '"{md.sys.color.primary}"');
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

test('a closed pen path has one first anchor and retains its closing handles', () => {
  const d = 'M0 0 C20 0 60 20 80 20 C100 20 -20 0 0 0 Z';
  const o = readOutline(d)!;
  assert.equal(o.points.length, 2);
  assert.equal(writeOutline(o), d);
  assert.equal(writeOutline(movePart(o, [0], 0, 'point', [10, 5], false, false)), 'M10 5 C30 5 60 20 80 20 C100 20 -10 5 10 5 Z');
  const turn = movePart(o, [0], 0, 'incoming', [20, 20], false, false);
  assert.deepEqual(turn.points[0]!.outgoing, [0, -20]);
  assert.deepEqual(movePart(o, [0], 0, 'incoming', [20, 20], true, false).points[0]!.outgoing, [20, 0]);
});

test('relative commands, quadratic handles and implicit closure survive editing', () => {
  const o = readOutline('m10,10 h40 v50 q30 30 60 0 t60 0z')!;
  assert.equal(o.points.length, 5);
  assert.equal(o.implicit, true);
  assert.deepEqual(o.points[2]!.outgoing, [70, 80]);
  assert.deepEqual(o.points[3]!.outgoing, [130, 40]);
  assert.equal(readOutline(writeOutline(o))!.points.length, 5);
  for (const d of ['M1 2 L3', 'M1 2 L2 3 M4 5 L6 7', 'M1 2 A20 20 0 0 1 40 60', 'M1 2L3 4Z 5 6']) assert.equal(readOutline(d), null);
});

test('inserting a point splits the cubic exactly, and several points move together', () => {
  const o = readOutline('M0 0 C0 100 100 100 100 0')!;
  const hit = onCurve(o.points, false, [50, 75], 6)!;
  const split = splitAt(o, hit.index, hit.t);
  assert.equal(writeOutline(split), 'M0 0 C0 50 25 75 50 75 C75 75 100 50 100 0');
  const moved = movePart(split, [0, 1], 0, 'point', [2, 3], false, false);
  assert.deepEqual(moved.points[1]!.outgoing, [77, 78]);
  assert.deepEqual(moved.points[2], split.points[2]);
  const corner = toggleAnchor(split, 1);
  assert.deepEqual(corner.points[1]!.incoming, [50, 75]);
  assert.ok(toggleAnchor(corner, 1).points[1]!.incoming[0] < 50);
});

test('a keyed path edits the layer-local frame and keeps both surrounding keys', async () => {
  const tree = composition(
    `<Layer id="l" start={1} x={100}><Path id="p" x={10} d={[{at:0,value:"M0 0 L30 0"},{at:1,value:"M0 0 C10 60 20 60 30 0",ease:"smooth"}]} stroke="#123456"/><Draw id="d" in={[ref('p')]}/><Output id="out" in={ref('d')}/></Layer>`,
  );
  const t = penTarget(tree, { kind: 'node', layer: 'l', node: 'p' }, 1.501)!;
  assert.equal(t.matrix[4], 110);
  assert.equal(writeOutline(t.contour), 'M0 0 C10 30 20 30 30 0');
  const next = t.source(writeOutline(movePart(t.contour, [0], 0, 'point', [2, 3], false, false)));
  const v = valueOf(next);
  assert.ok(v.kind === 'keys');
  assert.deepEqual(
    v.stops.map((s) => s.at),
    [0, 0.5, 1],
  );
  assert.equal(v.stops[2]!.ease, 'smooth');
  tree.root[0]!.children[0]!.children[0]!.attrs.d = next;
  await check(printTree(tree));
  assert.equal(tsxParams('test.tsx', tree).params.find((x) => x.prop === 'd')?.stops?.length, 3);
  assert.equal(blendOutline(t.contour, readOutline('M0 0 L1 1 Z')!, 0.5), null);
});

for (const closed of [false, true])
  test('each of seven anchors can move independently on a keyed ' + (closed ? 'closed' : 'open') + ' path', async () => {
    const shape = (y: number) => 'M20 40 L80 40 L140 ' + y + (closed ? ' L200 40 L220 180 L110 260 L10 160 Z' : ' L200 40 L260 40 L320 40 L380 40');
    const tree = composition(
      `<Path id="p" d={[{at:0,value:"${shape(40)}"},{at:2,value:"${shape(100)}",ease:"smooth"}]} fill="#112233" stroke="#556677" strokeWidth={6}/>`,
    );
    const attrs = tree.root[0]!.children[0]!.attrs;
    const pick = { kind: 'layer', layer: 'p' } as const;
    const t = penTarget(tree, pick, 1)!;
    assert.equal(writeOutline(t.contour), shape(70));
    for (let i = 0; i < 7; i++) {
      const moved = movePart(t.contour, [i], i, 'point', [0, 25], false, false);
      attrs.d = t.source(writeOutline(moved));
      const sampled = penTarget(tree, pick, 1)!.contour;
      assert.equal(sampled.points.length, 7);
      for (const [j, p] of sampled.points.entries()) {
        const [x, y] = t.contour.points[j]!.point;
        assert.deepEqual(p.point, [x, y + (i === j ? 25 : 0)]);
      }
      const replacement = penTarget(tree, pick, 1)!;
      const curve = toggleAnchor(replacement.contour, i);
      attrs.d = replacement.source(writeOutline(curve));
      const keys = valueOf(attrs.d);
      assert.ok(keys.kind === 'keys');
      assert.deepEqual(
        keys.stops.map((s) => s.at),
        [0, 1, 2],
      );
      assert.equal(keys.stops[2]!.ease, 'smooth');
      assert.deepEqual(penTarget(tree, pick, 1)!.contour.points[i]!.point, curve.points[i]!.point);
      await check(printTree(tree));
    }
    assert.deepEqual([attrs.fill, attrs.stroke, attrs.strokeWidth], ['"#112233"', '"#556677"', '{6}']);
  });

test('a seven-point pen loop can split its closing cubic while the paint animates', async () => {
  const make = (dy: number) =>
    pathAttrs([anchor([0, 0], 10, -dy), anchor([50, 0]), anchor([100, 10]), anchor([130, 60]), anchor([110, 110]), anchor([60, 130]), anchor([0, 100])], true)
      .d;
  const tree = composition(
    `<Path id="p" d={[{at:0,value:${make(0)}},{at:2,value:${make(60)}}]} fill={[{at:0,value:"#000000"},{at:2,value:"#ffffff"}]} stroke={[{at:0,value:"#ffffff"},{at:2,value:"#000000"}]} strokeWidth={[{at:0,value:6},{at:2,value:36}]}/>`,
  );
  const attrs = tree.root[0]!.children[0]!.attrs;
  const pick = { kind: 'layer', layer: 'p' } as const;
  const t = penTarget(tree, pick, 1)!;
  assert.equal(t.contour.points.length, 7);
  assert.equal(t.contour.implicit, false);
  const split = t.reshape((o) => splitAt(o, 6, 0.25))!;
  attrs.d = split.src;
  assert.equal(writeOutline(penTarget(tree, pick, 1)!.contour), split.d);
  for (const at of [0, 1, 2]) assert.equal(penTarget(tree, pick, at)!.contour.points.length, 8);
  const rows = tsxParams('test.tsx', tree).params;
  for (const prop of ['d', 'fill', 'stroke', 'strokeWidth'])
    assert.deepEqual(
      rows.find((p) => p.prop === prop)?.stops?.map((s) => s.t),
      [0, 2],
    );
  await check(printTree(tree));
});

test('splitting the same segment across keys preserves the animated curve, including line and cubic pairs', async () => {
  const tree = composition(
    '<Path id="p" d={[{at:0,value:"M0 0 L120 0 L120 100 Z"},{at:2,value:"M0 0 C10 64 72 96 120 0 L120 100 Z",ease:"smooth"}]} stroke="#112233"/>',
  );
  const attrs = tree.root[0]!.children[0]!.attrs;
  const pick = { kind: 'layer', layer: 'p' } as const;
  const start = penTarget(tree, pick, 0)!;
  const hit = onCurve(lifted(start.contour, true), true, [30, 0], 6)!;
  assert.equal(hit.t, 0.25);
  const middle = penTarget(tree, pick, 1)!;
  const split = middle.reshape((o) => splitAt(o, hit.index, hit.t))!;
  attrs.d = split.src;
  assert.equal(writeOutline(penTarget(tree, pick, 1)!.contour), split.d);
  assert.equal(writeOutline(penTarget(tree, pick, 0)!.contour), 'M0 0 L30 0 L120 0 L120 100 Z');
  const keys = valueOf(split.src);
  assert.ok(keys.kind === 'keys');
  assert.deepEqual(
    keys.stops.map((s) => [s.at, s.ease]),
    [
      [0, undefined],
      [2, 'smooth'],
    ],
  );
  await check(printTree(tree));
  const updated = penTarget(tree, pick, 1)!;
  attrs.d = updated.reshape((o) => ({ ...o, points: o.points.filter((_, i) => i !== 1) }))!.src;
  for (const at of [0, 1, 2]) assert.equal(penTarget(tree, pick, at)!.contour.points.length, 3);
  await check(printTree(tree));
  assert.equal(
    updated.reshape((o) => ({ ...o, points: o.points.slice(0, 1) })),
    null,
  );
});

test('topology edits decline to rewrite an unsupported key outside the current interval', () => {
  const tree = composition('<Path id="p" d={[{at:0,value:"M0 0 L120 0"},{at:1,value:"M0 0 L120 50"},{at:2,value:"M0 0 A60 60 0 0 1 120 0"}]}/>');
  const t = penTarget(tree, { kind: 'layer', layer: 'p' }, 0.5)!;
  assert.equal(
    t.reshape((o) => splitAt(o, 0, 0.5)),
    null,
  );
});

const paint = (src: string, at: number) =>
  paintTrack(
    src,
    { at, fps: 30, offset: 1 },
    () => ({}),
    (s) => s,
  );
test('pen paint keys start in layer time, auto-insert, replace and return to a constant', async () => {
  const tree = composition(
    '<Layer id="l" start={1}><Path id="p" d="M0 0 L20 20 Z" fill="#123456" stroke="#112233" strokeWidth={4}/><Draw id="draw" in={[ref(\'p\')]}/><Output id="out" in={ref(\'draw\')}/></Layer>',
  );
  const path = pickedPath(tree, { kind: 'layer', layer: 'l' })!;
  assert.equal(penClock(tree, path, 0), null);
  assert.equal(penClock(tree, path, 3), null);
  const clock = penClock(tree, path, 1.501);
  assert.deepEqual(clock, { fps: 30, at: 1.5, offset: 1 });
  const attrs = path.node.attrs;
  for (const name of ['fill', 'stroke', 'strokeWidth']) {
    const src = attrs[name]!;
    const first: string = paintTrack(
      src,
      clock,
      () => ({}),
      (s) => s,
    ).toggle()!;
    assert.equal(paint(first, 1.5).here, true);
    assert.equal(paint(first, 1.5).toggle(), src);
    attrs[name] = first;
    await check(printTree(tree));
    const next = name === 'strokeWidth' ? 8 : '#abcdef';
    const two = paint(first, 2).source(next);
    assert.equal(paint(two, 2).value, next);
    const three = paint(two, 1.75).toggle()!;
    assert.equal(paint(three, 1.75).toggle(), two);
    const replaced = paint(three, 1.75).source(next);
    assert.equal(paint(replaced, 1.75).value, next);
    assert.equal(paint(replaced, 1.75).toggle(), two);
    attrs[name] = replaced;
    const row = tsxParams('test.tsx', tree).params.find((p) => p.prop === name);
    assert.deepEqual(
      row?.stops?.map((s) => s.t),
      [1.5, 53 / 30, 2],
    );
  }
  await check(printTree(tree));
});
test('pen paint sampling respects alpha, tokens and easing, and edits preserve adjacent stops', () => {
  const colors = '{[{at:0,value:"#ff000000"},{at:1,value:"#0000ff"}]}';
  assert.equal(paint(colors, 1.5).value, '#0000ff80');
  const held = '{[{at:0,value:"{md.sys.color.primary}"},{at:1,value:"#fff",ease:"hold"}]}';
  assert.equal(paint(held, 1.5).value, '{md.sys.color.primary}');
  const widths = '{[{at:0,value:0},{at:1,value:8,ease:"smooth"}]}';
  assert.equal(paint(widths, 1.25).value, 1.25);
  const updated = paint(widths, 2).source(10);
  assert.deepEqual(valueOf(updated), {
    kind: 'keys',
    numeric: true,
    stops: [
      { at: 0, value: 0 },
      { at: 1, value: 10, ease: 'smooth' },
    ],
  });
  assert.equal(paint('{time * 4}', 1).toggle(), undefined);
  assert.equal(
    paintTrack(
      widths,
      null,
      () => ({}),
      (s) => s,
    ).source(2),
    widths,
  );
});

test('shapeBounds handles drag slop, shift/alt modifiers, zoom scale and equal-aspect shapes', () => {
  // below drag slop or zero-area returns null
  assert.equal(shapeBounds('Rect', [100, 100], [102, 102], 1, 4), null);
  assert.equal(shapeBounds('Rect', [100, 100], [140, 100], 1, 4), null);
  assert.equal(shapeBounds('Ellipse', [100, 100], [100, 140], 1, 4), null);
  // normal drag (positive dx, negative dy)
  assert.deepEqual(shapeBounds('Rect', [260, 160], [300, 110], 1, 4), { x: 280, y: 135, w: 40, h: 50 });
  // shift constrains Rect/Ellipse to equal width and height
  assert.deepEqual(shapeBounds('Rect', [260, 160], [300, 110], 1, 4, { shift: true }), { x: 285, y: 135, w: 50, h: 50 });
  // alt drags from centre
  assert.deepEqual(shapeBounds('Rect', [260, 160], [300, 110], 1, 4, { alt: true }), { x: 260, y: 160, w: 80, h: 100 });
  // shift + alt with zoom factor k = 2 (matches studio/test/shape.test.tsx Shift+F9)
  assert.deepEqual(shapeBounds('Ellipse', [130, 80], [90, 60], 2, 4, { shift: true, alt: true }), { x: 130, y: 80, w: 80, h: 80 });
  // Polygon and Star always constrain equal aspect even without Shift
  assert.deepEqual(shapeBounds('Polygon', [260, 160], [300, 110], 1, 4), { x: 285, y: 135, w: 50, h: 50 });
  assert.deepEqual(shapeBounds('Star', [260, 160], [300, 110], 1, 4, { alt: true }), { x: 260, y: 160, w: 100, h: 100 });
});

for (const tag of ['Rect', 'Ellipse', 'Polygon', 'Star'] as const satisfies readonly ShapeTag[])
  test(`drawing ${tag} creates a wired layer that compiles cleanly across all paint modes and supports selection and path conversion`, async () => {
    const bounds = shapeBounds(tag, [260, 160], [300, 110], 1, 4)!;
    const style = { ...defaultPen, fill: '#ccaa55', stroke: '#336699', strokeWidth: 2.5 };
    for (const mode of ['both', 'fill', 'stroke'] as const) {
      const attrs = shapeAttrs(tag, bounds, 1.5, { ...style, fillOn: mode !== 'stroke', strokeOn: mode !== 'fill' });
      assert.equal(attrs.fill, mode !== 'stroke' ? '"#ccaa55"' : undefined);
      assert.equal(attrs.stroke, mode !== 'fill' ? '"#336699"' : undefined);
      assert.equal(attrs.strokeWidth, mode !== 'fill' ? '{2.5}' : undefined);
      const tree = composition();
      const id = newId(
        tag,
        tree.root[0]!.children.map((c) => c.id),
      );
      const r = editTop(tree.root[0]!, { edit: 'add', node: { tag, id, attrs } });
      assert.ok(r.ok, r.ok ? '' : r.why);
      const layer = r.layer.children[0]!;
      assert.equal(layer.tag, 'Layer');
      assert.equal(layer.id, tag.toLowerCase() + '1');
      assert.equal(layer.attrs.start, '{1.5}');
      assert.equal(layer.attrs.x, attrs.x);
      assert.equal(layer.attrs.y, attrs.y);
      assert.deepEqual(broken(layer), []);
      assert.deepEqual(graphOf(layer).drawn, ['shape']);
      const nextTree = { ...tree, root: [r.layer] };
      // Compiler accepts the generated TSX with zero diagnostics
      const compiled = await compileTsxSources('test.tsx', { 'test.tsx': printTree(nextTree) });
      assert.ok(compiled.composition, JSON.stringify(compiled.diagnostics));
      assert.deepEqual(compiled.diagnostics, []);
      // Selecting the layer exposes the shape node to the paint panel
      const picked = pickedPath(nextTree, { kind: 'layer', layer: layer.id }, true);
      assert.ok(picked);
      assert.equal(picked.node.tag, tag);
      assert.equal(picked.node.id, 'shape');
      // Converting the created shape to a Path in place also compiles cleanly
      const converted = convertPath(nextTree, `${layer.id}/shape`);
      await check(printTree(converted));
    }
  });

test('drawing several shapes in one composition produces unique layer ids and compiles cleanly', async () => {
  let tree = composition();
  const drawnIds: string[] = [];
  for (const [tag, dx, dy] of [
    ['Rect', 40, 50],
    ['Rect', 60, 30],
    ['Ellipse', 50, 50],
    ['Polygon', 40, -50],
    ['Star', -40, 50],
  ] as const) {
    const id = newId(
      tag,
      tree.root[0]!.children.map((c) => c.id),
    );
    const bounds = shapeBounds(tag, [200, 150], [200 + dx, 150 + dy], 1, 4)!;
    const attrs = shapeAttrs(tag, bounds, 0);
    const r = editTop(tree.root[0]!, { edit: 'add', node: { tag, id, attrs } });
    assert.ok(r.ok, r.ok ? '' : r.why);
    drawnIds.push(id);
    tree = { ...tree, root: [r.layer] };
  }
  assert.deepEqual(drawnIds, ['rect1', 'rect2', 'ellipse1', 'polygon1', 'star1']);
  const compiled = await compileTsxSources('test.tsx', { 'test.tsx': printTree(tree) });
  assert.ok(compiled.composition, JSON.stringify(compiled.diagnostics));
  assert.deepEqual(compiled.diagnostics, []);
});
