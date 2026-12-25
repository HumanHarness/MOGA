// The step that leaves `<Group>` a timeline folder (core/tsx-folders.ts, issue #1847): what it writes, case by case;
// test/tsx-folders-frames.test.ts draws random films and the library before and after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTsx } from '../ops/tsx-parse.ts';
import { foldersOnly, paramLines } from '../core/tsx-folders.ts';
import { joinGroups } from '../core/tsx-join.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { printTree, type TsxEl } from '../core/tsx-tree.ts';

const film = (body: string) => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    ${body}
  </Composition>
);
`;
const fold = (src: string, home = 'film', taken: string[] = []) => {
  const r = foldersOnly(parseTsx(src), home, taken);
  // everything written reads back as it was written
  for (const t of [r.tree, ...r.made.map((m) => m.tree)]) assert.equal(printTree(parseTsx(printTree(t))), printTree(t));
  return { ...r, text: printTree(r.tree), files: Object.fromEntries(r.made.map((m) => [m.name, printTree(m.tree)])) };
};
const shape = (e: TsxEl): string => `${e.tag}#${e.id}${e.children.length ? `(${e.children.map(shape).join(' ')})` : ''}`;
const under = (r: { tree: { root: TsxEl[] } }) => r.tree.root[0]!.children.map(shape).join(' ');

test('a folder stays a folder, its switches with it', () => {
  const src = film('<Group id="g" locked={true} label="blue"><Rect id="a" w={9} h={9} /><Group id="h"><Rect id="b" w={9} h={9} /></Group></Group>');
  const r = fold(src);
  assert.equal(r.text, printTree(parseTsx(src)));
  assert.deepEqual([r.made, r.notes], [[], []]);
});

test('shapes placed together are one layer that draws each of them, with what the group had', () => {
  const r = fold(film('<Group id="card" x={9} opacity={0.5}><Rect id="a" w={9} h={9} /><Group id="f"><Text id="b" text="Hi" size={9} /></Group></Group>'));
  assert.equal(under(r), 'Layer#card(Rect#a Text#b Draw#draw Output#out)');
  const card = r.tree.root[0]!.children[0]!;
  assert.deepEqual(card.attrs, { x: '{9}', opacity: '{0.5}' });
  assert.equal(card.children[2]!.attrs.in, '{[ref("a"), ref("b")]}');
});

test('a group with a picture, or with layers that have their own time, goes into a file beside this one', () => {
  for (const inside of ['<Image id="a" src="media/a.png" w={9} h={9} />', '<Rect id="a" start={1} w={9} h={9} />']) {
    const r = fold(film(`<Group id="card" x={9}>${inside}</Group>`), 'film', ['card']);
    assert.equal(under(r), 'FilmCard2#card');
    assert.match(r.text, /import FilmCard2 from "\.\/film\/card-2\.tsx";/);
    assert.equal(shape(r.made[0]!.tree.root[0]!), `Group#root(${inside.includes('Image') ? 'Image' : 'Rect'}#a)`);
  }
});

test('a file whose elements are shown for a while is shown for that while, and starts its clock there', () => {
  const r = fold(
    film(
      '<Group id="scene" x={9} opacity={[{ at: 2, value: 0 }, { at: 3, value: 1 }]}><Rect id="a" start={2} duration={1} w={9} h={9} /><Group id="f"><Rect id="b" start={2.5} duration={1.5} w={(t) => t} h={9} /></Group></Group>',
    ),
  );
  const { opacity, ...scene } = r.tree.root[0]!.children[0]!.attrs;
  assert.deepEqual(scene, { x: '{9}', start: '{2}', duration: '{2}' });
  assert.match(opacity!, /at: 0, .*at: 1, /);
  const [a, f] = r.made[0]!.tree.root[0]!.children;
  assert.deepEqual([a!.attrs.start, f!.children[0]!.attrs.start, f!.children[0]!.attrs.w], [undefined, '{0.5}', '{(t) => t}']);
  // one that is always there keeps the film's clock
  const always = fold(film('<Group id="scene" x={9}><Rect id="a" start={2} duration={1} w={9} h={9} /><Rect id="b" w={9} h={9} /></Group>'));
  assert.deepEqual(always.tree.root[0]!.children[0]!.attrs, { x: '{9}' });
});

test('two cards that hold elements of the same ids each keep their own', () => {
  const card = (id: string, src: string) =>
    `<Group id="${id}" x={9}><Image id="photo" src="media/${src}.png" w={9} h={9} /><Text id="label" text="${src}" size={9} /><Rect id="plate" w={(t) => size("label").w + 8} h={9} /></Group>`;
  const r = fold(film(card('one', 'a') + card('two', 'b')));
  assert.deepEqual([under(r), r.notes], ['FilmOne#one FilmTwo#two', []]);
  for (const [name, src] of [
    ['film/one', 'a'],
    ['film/two', 'b'],
  ]) {
    assert.match(r.files[name!]!, new RegExp(`text="${src}"`));
    assert.match(r.files[name!]!, /size\("label"\)\.w \+ 8/);
  }
});

test('a masked group is a folder of the layer and its matte', () => {
  const r = fold(film('<Group id="g" mask="luma"><Text id="m" text="A" size={9} /><Rect id="a" w={9} h={9} /></Group>'));
  assert.equal(under(r), 'Group#g(Text#m Rect#a)');
  const [m, a] = r.tree.root[0]!.children[0]!.children;
  assert.deepEqual([m!.attrs.off, a!.attrs.matte, a!.attrs.matteMode], ['{true}', '{ref("m")}', '"luma"']);
});

const COMPONENT = `export const params = {
  // how big
  size: { type: 'number', default: 9, min: 0 },
  label: { type: 'string', default: 'a, b }', translate: true },
  rows: { type: 'list', default: ['a', 'b'] },
  unused: { type: 'number', default: 1 },
};

export default () => {
  const half = size / 2;
  const other = unused;
  return (
    <Group id="root">
      <Group id="card" x={half} y={(t) => size('name').h}>
        <Text id="name" text={label} size={half} start={1} />
      </Group>
      <Rect id="line" w={(t) => size('name').w} h={2} />
      {rows.map((row, i) => (
        <Group id="row" y={i * 9}>
          <Text id="cell" text={row} x={i + size} w={size('line').w} start={1} size={9} />
        </Group>
      ))}
    </Group>
  );
};
`;

test('a file made of a component asks for what its elements read, and gives back what is measured in it', () => {
  const r = fold(COMPONENT, 'table');
  assert.deepEqual(r.notes, []);
  const card = r.files['table/card']!;
  assert.match(card, /size: \{ type: 'number', default: 9, min: 0 \}/);
  assert.match(card, /const half = size \/ 2;/);
  assert.doesNotMatch(card, /unused|rows|const other/);
  const row = r.files['table/row']!;
  assert.match(row, /text=\{row\}/);
  assert.match(row, /x=\{index \+ size\}/);
  assert.match(row, /w=\{lineW\}/);
  assert.match(r.text, /<TableCard\b[^>]*label=\{label\}/);
  assert.match(r.text, /size\('card\/name'\)\.w/);
  assert.match(r.text, /<TableRow\b[^>]*index=\{i\}[^>]*lineW=\{\(t\) => size\('line'\)\.w\}[^>]*row=\{row\}/s);
});

test('what cannot be told apart is kept as written, and said', () => {
  const src = film('<Null id="n" x={9} /><Group id="g" x={9}><Image id="a" src="media/a.png" w={9} h={9} parent={ref("n")} /></Group>');
  const r = fold(src);
  assert.equal(r.text, printTree(parseTsx(src)));
  assert.deepEqual(r.notes, ['g: it is kept as written, as what it holds is tied to `n`, outside it']);
});

test('parameters are told apart whatever their text holds', () => {
  assert.deepEqual(
    paramLines(
      `export const params = {a: { type: 'string', default: '}, b: {' }, /* c: { } */ d: { type: 'list', default: ['x,y', "z"] }, 'e': { type: 'number' }};`,
    ).map((p) => p.name),
    ['a', 'd', 'e'],
  );
});

test('two layers of one id that one layer would hold stay in files of their own, each found where it went', () => {
  const r = fold(film('<Group id="card" x={9}><Rect id="plate" w={9} h={9} /><Group id="card"><Ellipse id="plate" w={9} h={9} /></Group></Group>'));
  assert.deepEqual([under(r), r.notes], ['FilmCard#card', []]);
  assert.doesNotMatch(r.files['film/card']!, /ref\(/);
  const made = 'film/card';
  assert.deepEqual(r.where(['card', 'plate']), { ids: ['card', 'plate'], tag: 'Rect', made });
  assert.deepEqual(r.where(['card', 'card', 'plate']), { ids: ['card', 'card', 'plate'], tag: 'Ellipse', made });
});

test('a part in a repeat is given which copy it is as it is drawn', () => {
  const r = fold(film('<Repeat id="row" count={3}><Group id="card" x={9}><Image id="photo" src="a.png" w={(t) => 9 + i} h={9} /></Group></Repeat>'));
  assert.match(r.text, /index=\{\(t\) => i\}/);
});

test('a shape alone in a group says what the group did, in the same file, and one that cannot is left in the group', () => {
  const joined = (body: string) => joinGroups(parseTsx(film(body))).root[0]!.children[0]!;
  const card = joined(
    '<Group id="card" x={40} rotate={30} scale={2} opacity={0.5} start={1} duration={2}><Rect id="plate" w={9} h={9} rotate={15} scale={0.5} start={0.5} /></Group>',
  );
  assert.deepEqual(card.attrs, {});
  const { x, rotate, scale, opacity, start, duration } = card.children[0]!.attrs;
  assert.deepEqual([x, rotate, scale, opacity, start, duration], ['{40}', '{45}', '{1}', '{0.5}', '{1.5}', '{1.5}']);
  // turned about its corner, the group's turn is not the shape's
  const corner = joined('<Group id="card" rotate={30}><Rect id="plate" w={9} h={9} anchorX={0} rotate={15} /></Group>');
  assert.equal(corner.attrs.rotate, '{30}');
  assert.equal(corner.children[0]!.attrs.rotate, '{15}');
});

test('keys that elements share are written out where a group did something, and stay shared elsewhere', () => {
  const fade = 'const fade = [{ at: 0, value: 0 }, { at: 1, value: 1 }];\n';
  const src =
    fade +
    film(
      '<Rect id="a" w={9} h={9} opacity={fade} /><Group id="folder"><Rect id="b" w={9} h={9} opacity={fade} /></Group>' +
        '<Group id="card" x={9} start={1}><Image id="c" src="media/a.png" opacity={fade} /></Group>',
    );
  const { files } = upgrade([{ path: 'compositions/film.tsx', tree: parseTsx(src) }], '2.0');
  const at = (p: string) => printTree(files.find((f) => f.path === p)!.tree);
  assert.match(at('compositions/film.tsx'), /id="a"[^>]*opacity=\{fade\}/);
  assert.match(at('compositions/film.tsx'), /id="b"[^>]*opacity=\{fade\}/);
  const made = files.find((f) => f.path !== 'compositions/film.tsx');
  const c = made ? printTree(made.tree) : at('compositions/film.tsx');
  assert.match(c, /id="c"[^>]*opacity=\{\[\{ ?at: 0, value: 0 ?\}, \{ ?at: 1, value: 1 ?\}\]\}/);
});
