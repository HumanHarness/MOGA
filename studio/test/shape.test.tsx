import { expect, open, test } from 'nsh/test';
import { editTop, graphOf } from '../../core/node-edits.ts';

for (const tag of ['Rect', 'Ellipse', 'Polygon', 'Star']) {
  test('draw one native ' + tag + ' from the preview', async () => {
    const app = await open('./pen-entry.tsx', { width: 740, height: 580, locale: 'zh-CN' });
    await app.waitFor('id:camera-tool-shape');
    if (tag === 'Rect') await app.keyboard.press('q');
    else {
      await app.press('id:camera-tool-shape');
      await app.waitFor('id:pen-style');
      expect(app.shows('id:shape-Rect')).toBe(false);
      await app.press('id:camera-tool-shape');
      await app.waitFor('id:shape-' + tag);
      if (tag === 'Star') await app.screenshot('../out/pen/shape-menu.png');
      await app.press('id:shape-' + tag);
      await app.waitFor('id:pen-style');
      await app.keyboard.press('v');
      await app.press('id:camera-tool-shape');
    }
    await app.waitFor('id:pen-style');
    const writes = () => app.requests().filter((r) => r.url.endsWith('/write_tsx_nodes'));
    await app.keyboard.press('f3');
    await app.keyboard.press('f9');
    await app.waitFor('id:shape-draft');
    await app.keyboard.press('escape');
    await app.keyboard.press('f10');
    await app.waitUntil(() => !app.shows('id:shape-draft'));
    await app.keyboard.press(tag === 'Ellipse' ? 'Shift+F9' : 'f9');
    await app.waitFor('id:shape-draft');
    if (tag === 'Star') await app.screenshot('../out/pen/shape-star.png');
    expect(writes().length).toBe(0);
    await app.keyboard.press('f10');
    await app.wait(200);
    expect(writes().length).toBe(1);
    const { layer, edit } = JSON.parse(writes()[0]!.body!).tsxEdit;
    expect(layer).toBe(null);
    const saved = editTop({ tag: 'Composition', id: 'pen', attrs: {}, children: [] }, edit);
    if (!saved.ok) throw new Error(saved.why);
    const drawn = saved.layer.children[0]!;
    expect(drawn.tag).toBe('Layer');
    expect(drawn.attrs.start).toBe(edit.node.attrs.start);
    const graph = graphOf(drawn);
    const { attrs, tag: actual } = graph.nodes[0]!;
    expect(graph.drawn[0]).toBe(graph.nodes[0]!.id);
    expect(actual).toBe(tag);
    expect(attrs.strokeWidth).toBe('{4}');
    expect(!!attrs.fill && !!attrs.stroke).toBe(true);
    if (tag === 'Ellipse') {
      expect(drawn.attrs.x).toBe('{130}');
      expect(drawn.attrs.y).toBe('{80}');
      expect(attrs.w).toBe('{80}');
      expect(attrs.h).toBe('{80}');
    } else if (tag === 'Rect') {
      expect(drawn.attrs.x).toBe('{280}');
      expect(drawn.attrs.y).toBe('{135}');
      expect(attrs.w).toBe('{40}');
      expect(attrs.h).toBe('{50}');
    } else {
      expect(attrs.radius).toBe('{25}');
      expect(tag === 'Star' ? attrs.points : attrs.sides).toBe(tag === 'Star' ? '{5}' : '{6}');
    }
  });
}
test('selected rectangle can key its fill', async () => {
  const app = await open('./pen-entry.tsx', { width: 740, height: 580, locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-shape');
  await app.keyboard.press('Shift+F8');
  await app.waitFor('id:pen-style');
  await app.press('id:pen-style');
  await app.waitFor('id:pen-fill-key');
  await app.press('id:pen-fill-key');
  await app.wait(200);
  const writes = app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
  expect(writes.length).toBe(1);
  expect(JSON.parse(writes[0]!.body!).tsxEdit.element).toBe('pen/box');
});

test('compact shape menu draws a stroke-only ellipse by dragging', async () => {
  const app = await open('./pen-entry.tsx', { width: 400, height: 640, locale: 'zh-CN', colorScheme: 'dark' });
  await app.waitFor('id:camera-tool-shape');
  await app.keyboard.press('f1');
  await app.press('id:camera-tool-shape');
  await app.waitFor('id:pen-style');
  expect(app.shows('id:shape-Rect')).toBe(false);
  await app.press('id:camera-tool-shape');
  await app.waitFor('id:shape-Ellipse');
  await app.press('id:shape-Ellipse');
  await app.waitFor('id:pen-style');
  await app.press('id:pen-style');
  await app.waitFor('id:pen-fill-toggle');
  await app.press('id:pen-fill-toggle');
  await app.waitUntil(() => !app.shows('id:pen-fill-color'));
  await app.keyboard.press('escape');

  await app.drag('id:drawing-frame', { x: 84, y: 60 });
  await app.wait(200);
  const writes = app.requests().filter((r) => r.url.endsWith('/write_tsx_nodes'));
  expect(writes.length).toBe(1);
  const { tag, attrs } = JSON.parse(writes[0]!.body!).tsxEdit.edit.node;
  expect(tag).toBe('Ellipse');
  expect(!attrs.fill && !!attrs.stroke).toBe(true);
  expect(attrs.w).toBe('{84}');
  expect(attrs.h).toBe('{60}');
});
