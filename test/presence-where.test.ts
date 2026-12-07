// Where the others' picks are outlined on the frame (studio/features/presence-where.ts): a line round each element
// picked, one tab over them all, and past MANY elements only the frame round them all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MANY, TAB_H, around, outlinesOf, placeTabs } from '../studio/features/presence-where.ts';

const box = (x: number, y: number) => ({ x, y, w: 10, h: 10 });

test('a line round each element picked, and the tab over them all; one off screen is left out', () => {
  const boxes = [
    { layer: 'a', box: box(0, 0) },
    { layer: 'b', box: box(100, 50) },
  ];
  assert.deepEqual(outlinesOf(['a', 'b', 'gone'], boxes), { lines: [box(0, 0), box(100, 50)], tab: { x: 0, y: 0, w: 110, h: 60 } });
  assert.equal(outlinesOf(['gone'], boxes), null);
});

test('past MANY elements, only the frame round them all', () => {
  const names = Array.from({ length: MANY + 1 }, (_, i) => `e${i}`);
  const boxes = names.map((layer, i) => ({ layer, box: box(i * 10, 0) }));
  const o = outlinesOf(names, boxes)!;
  assert.deepEqual(o.lines, [around(boxes.map((b) => b.box))]);
  assert.deepEqual(o.tab, { x: 0, y: 0, w: (MANY + 1) * 10, h: 10 });
});

test('two tabs that would cover each other: the later one moves down a row', () => {
  const at = placeTabs(
    [
      { box: box(0, 0), name: 'Claude Code · 3' },
      { box: box(5, 2), name: '小林' },
      { box: box(500, 0), name: 'Codex' },
    ],
    1,
  );
  assert.deepEqual(at, [
    { x: 0, y: 0 },
    { x: 5, y: TAB_H },
    { x: 500, y: 0 },
  ]);
});
