// The values an edit leaves alone are kept (studio/features/tsx-keys.ts KeptParams, #1834). Kept or worked out afresh,
// they are the same after any edits in any order: of the element, and of what its values follow without being in it (a
// camera beside it, its layer's start, the frame's width, a shared value, what a component takes). Each edit's answer
// is parsed again and shared with the tree held, as the Studio takes it. What each element names in the others is kept
// the same way (core/tsx-dependencies.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { besideOf, elementAt } from '../core/tsx-attr.ts';
import { printTree, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { shareTree } from '../core/tree-share.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { dependencies } from '../core/tsx-dependencies.ts';
import { tsxParams, type KeptParams } from '../studio/features/tsx-keys.ts';

const FILM = `import Card from './card.tsx';

const fade = [{ at: 0, value: 0 }, { at: 1, value: 1 }];

export default (
  <Composition id="film" duration={6} fps={30} height={720} width={1280}>
    <Text id="title" opacity={fade} size={80} text="Hi" x={[{ at: 0, value: 0 }, { at: 1, value: 200 }]} y={90} />
    <Card id="card" x={300} y={300} />
    <Layer id="badge" start={1} duration={3}>
      <Rect id="bar" w={[{ at: 0, value: 10 }, { at: 1, value: 90 }]} h={20} fill="#f00" />
      <Draw id="draw" in={[ref('bar')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Group id="pair" start={0.5}>
      <Rect id="left" w={40} h={40} fill="#0f0" />
      <Rect id="right" w={40} h={40} fill="#00f" rotate={[{ at: 0, value: 0 }, { at: 2, value: 90 }]} />
    </Group>
    <Camera id="eye" lens="50mm" x={640} y={360} z={1200} />
  </Composition>
);
`;

/** Every element of a tree with the list it stands in and its path, found by walking it. */
function walk(els: TsxEl[], up: string[] = []): { el: TsxEl; beside: TsxEl[]; path: string[] }[] {
  return els.flatMap((el) => [{ el, beside: els, path: [...up, el.id] }, ...walk(el.children, [...up, el.id])]);
}

for (const seed of [1, 2, 3, 4, 5, 6])
  test(`values kept across edits are the values worked out afresh (seed ${seed})`, () => {
    let random = seed * 2654435761;
    const roll = (n: number) => {
      random ^= random << 13;
      random ^= random >>> 17;
      random ^= random << 5;
      return (random >>> 0) % n;
    };
    const kept: KeptParams = new WeakMap();
    const camera = parseTsx(FILM).root[0]!.children.at(-1)!;
    let input: string | undefined = 'number';
    let tree: TsxTree = parseTsx(FILM);
    const did: string[] = [];
    let reused = 0;
    let linked = false;
    for (let step = 0; step < 150; step++) {
      const next = structuredClone(tree);
      const root = next.root[0]!;
      const all = walk(root.children).map((x) => x.el);
      const el = (id: string) => all.find((x) => x.id === id);
      const act = ['value', 'keys', 'follow', 'camera', 'start', 'width', 'shared', 'component', 'depth', 'order', 'nothing'][roll(11)]!;
      did.push(act);
      const any = all[roll(all.length)]!;
      if (act === 'value') any.attrs.x = `{${roll(500)}}`;
      else if (act === 'keys') any.attrs.y = `{[{ at: 0, value: ${roll(9)} }, { at: 1, value: ${roll(99)} }]}`;
      else if (act === 'follow') any.attrs.h = `{size("${['title', 'bar', 'left', 'gone'][roll(4)]}").${roll(2) ? 'w' : 'h'}}`;
      else if (act === 'camera') root.children = el('eye') ? root.children.filter((x) => x.id !== 'eye') : [...root.children, structuredClone(camera)];
      else if (act === 'start') el(['badge', 'pair'][roll(2)]!)!.attrs.start = `{${roll(4) / 2}}`;
      else if (act === 'width') root.attrs.width = `{${[1280, 1920, 720][roll(3)]}}`;
      else if (act === 'shared') {
        const top = next.tops.find((t) => t.src.includes('fade'))!;
        top.src = `const fade = [{ at: 0, value: 0 }, { at: 1, value: ${1 + roll(9)} }];`;
      } else if (act === 'component') input = [undefined, 'number', 'color'][roll(3)];
      else if (act === 'depth') any.attrs.threeD = `{${roll(2) === 1}}`;
      else if (act === 'order') root.children.push(root.children.shift()!);
      const read = parseTsx(printTree(next));
      if (input) read.definitions = { Card: { inputs: { amount: { type: input } } } } as unknown as TsxTree['definitions'];
      const was = new Set(walk(tree.root).map((x) => x.el));
      tree = shareTree(tree, read);
      for (const x of walk(tree.root)) {
        if (was.has(x.el)) reused++;
        assert.equal(besideOf(tree, x.el), x.beside);
        assert.equal(elementAt(tree, x.path), x.el);
      }
      const after = did.slice(-6).join(', ');
      assert.deepEqual(tsxParams('film.tsx', tree, true, undefined, null, kept), tsxParams('film.tsx', tree, true), `after ${after}`);
      // read again from new objects, nothing is kept
      assert.deepEqual(dependencies(tree), dependencies(structuredClone(tree)), `after ${after}`);
      linked ||= dependencies(tree).edges.some((e) => e.to.attr === 'h');
    }
    assert.ok(linked, 'an element followed another');
    assert.ok(reused > 0, 'edits left elements the same objects');
  });
