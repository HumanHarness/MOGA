// paste_elements, paste_keyframes and slip_elements on a TSX composition (ops/registry/tsx-paste.ts): copies keep their
// times to each other and take ids of their own; keyframes go at the playhead; a video shows from further in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={10}>
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Video id="clip" src="media/a.mp4" offset={1} start={2} duration={2} />
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx);
  const root = () => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!;
  return { run, root, dir, ctx };
}

test('paste_elements duplicates after the last ends, keeping their times to each other', async () => {
  const { run, root } = project();
  const r = await run('paste_elements', { elements: ['card', 'clip'] });
  assert.deepEqual(r, {
    elements: [
      { element: 'card-2', start: 4, end: 6 },
      { element: 'clip-2', start: 5, end: 7 },
    ],
  });
  assert.deepEqual(
    root().children.map((c) => [c.id, c.attrs.start, c.children.map((k) => k.id).join()]),
    [
      ['card', '{1}', 'plate'],
      ['clip', '{2}', ''],
      ['card-2', '{4}', 'plate'],
      ['clip-2', '{5}', ''],
    ],
  );
  await run('paste_elements', { elements: ['film/card/plate'], at: 0 }).then(
    () => assert.fail('plate is inside card'),
    (e: Error) => assert.match(e.message, /inside card/),
  );
});

test('paste_keyframes puts the earliest at the playhead, onto the elements named', async () => {
  const { run, root } = project();
  // copied at 1 s and 1.5 s on the clock; pasted at 2 s onto plate (which starts at 1 s)
  await run('paste_keyframes', {
    at: 2,
    keys: [
      { element: 'plate', value: 'opacity', t: 1, v: 0 },
      { element: 'plate', value: 'opacity', t: 1.5, v: 1, ease: 'linear' },
    ],
  });
  assert.equal(root().children[0]!.children[0]!.attrs.opacity, "{[{at: 1, value: 0}, {at: 1.5, value: 1, ease: 'linear'}]}");
  await run('paste_keyframes', { at: 1, keys: [{ element: 'plate', value: 'x', t: 1, v: 500 }] });
  assert.equal(root().children[0]!.children[0]!.attrs.x, '{[{at: 0, value: 500}, {at: 2, value: 1000}]}');
});

test('slip_elements shows a video from further in, and refuses before its start or what plays no source', async () => {
  const { run, root } = project();
  assert.deepEqual(await run('slip_elements', { elements: ['clip'], by: 15 }), { elements: [{ element: 'clip', in: 1.5 }] });
  assert.equal(root().children[1]!.attrs.offset, '{1.5}');
  await assert.rejects(run('slip_elements', { elements: ['clip'], by: -60 }), /before its source/);
  await assert.rejects(run('slip_elements', { elements: ['plate'], by: 1 }), /plays no source/);
});

test('cut + paste in TSX layer composition (Layer with child nodes, refs, keyframes, folders, and cross-composition)', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const filmFile = path.join(dir, 'compositions', 'film.tsx');
  const otherFile = path.join(dir, 'compositions', 'other.tsx');
  fs.writeFileSync(
    filmFile,
    `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={10}>
    <Layer id="hero" start={1} duration={3} opacity={[{ at: 0, value: 0 }, { at: 3, value: 1 }]}>
      <Rect id="box" x={[{ at: 0, value: 100 }, { at: 3, value: 400 }]} y={200} w={200} h={100} fill="#ff6600" />
      <Draw id="draw" in={ref('box')} />
      <Blur id="blur" in={ref('draw')} radius={8} />
      <Output id="out" in={ref('blur')} />
    </Layer>
    <Group id="folder">
      <Layer id="a" start={1} duration={2}>
        <Rect id="ar" x={0} y={0} w={50} h={50} fill="#00ff00" />
        <Draw id="ad" in={ref('ar')} />
        <Output id="ao" in={ref('ad')} />
      </Layer>
      <Layer id="b" start={2} duration={2}>
        <Rect id="br" x={60} y={0} w={50} h={50} fill="#0000ff" />
        <Draw id="bd" in={ref('br')} />
        <Output id="bo" in={ref('bd')} />
      </Layer>
    </Group>
  </Composition>
);
`,
  );
  fs.writeFileSync(
    otherFile,
    `export default (
  <Composition id="other" width={1280} height={720} fps={30} duration={10}>
    <Layer id="base" start={0} duration={10}>
      <Rect id="bg" x={0} y={0} w={1280} h={720} fill="#000000" />
      <Draw id="d" in={ref('bg')} />
      <Output id="o" in={ref('d')} />
    </Layer>
  </Composition>
);
`,
  );
  const ctx = createContext(dir);

  // Copy & Paste a <Layer> with child nodes, refs and keyframes
  const copied = (await registry.run('paste_elements', { composition: 'film', elements: ['hero'], at: 5 }, ctx)) as {
    elements: { element: string; start: number; end: number }[];
  };
  assert.deepEqual(copied.elements, [{ element: 'hero-2', start: 5, end: 8 }]);
  const afterCopy = parseTsx(fs.readFileSync(filmFile, 'utf8')).root[0]!;
  const hero2 = afterCopy.children.find((c) => c.id === 'hero-2')!;
  assert.equal(hero2.children.length, 4);
  assert.match(hero2.attrs.opacity!, /at: 3, value: 1/);

  // Cut (delete_elements) then Paste back via from_version (<commit>^) into same composition AND multiple times
  await registry.run('delete_elements', { composition: 'film', elements: ['hero'] }, ctx);
  const delCommit = history.head(ctx.project)!.id;
  assert.equal(
    parseTsx(fs.readFileSync(filmFile, 'utf8')).root[0]!.children.some((c) => c.id === 'hero'),
    false,
  );
  const pasted = (await registry.run(
    'paste_elements',
    { composition: 'film', from: 'film', from_version: `${delCommit}^`, elements: ['hero'], at: 2 },
    ctx,
  )) as { elements: { element: string; start: number; end: number }[] };
  assert.deepEqual(pasted.elements, [{ element: 'hero', start: 2, end: 5 }]);
  const pastedAgain = (await registry.run(
    'paste_elements',
    { composition: 'film', from: 'film', from_version: `${delCommit}^`, elements: ['hero'], at: 6 },
    ctx,
  )) as { elements: { element: string; start: number; end: number }[] };
  assert.deepEqual(pastedAgain.elements, [{ element: 'hero-3', start: 6, end: 9 }]);

  // Paste the cut layer into another TSX composition
  const cross = (await registry.run(
    'paste_elements',
    { composition: 'other', from: 'film', from_version: `${delCommit}^`, elements: ['hero'], at: 1 },
    ctx,
  )) as { elements: { element: string; start: number; end: number }[] };
  assert.deepEqual(cross.elements, [{ element: 'hero', start: 1, end: 4 }]);
  assert.deepEqual(
    parseTsx(fs.readFileSync(otherFile, 'utf8')).root[0]!.children.map((c) => c.id),
    ['base', 'hero'],
  );

  // Copy a layer inside a layer-group folder and copy the folder itself
  const fromFolder = (await registry.run('paste_elements', { composition: 'film', elements: ['a'], at: 4 }, ctx)) as {
    elements: { element: string; start: number; end: number }[];
  };
  assert.deepEqual(fromFolder.elements, [{ element: 'a-2', start: 4, end: 6 }]);
  const folderCopy = (await registry.run('paste_elements', { composition: 'film', elements: ['folder'], at: 5 }, ctx)) as {
    elements: { element: string; start: number; end: number }[];
  };
  assert.deepEqual(folderCopy.elements, [{ element: 'folder-2', start: 5, end: 8 }]);
  const folder2 = parseTsx(fs.readFileSync(filmFile, 'utf8')).root[0]!.children.find((c) => c.id === 'folder-2')!;
  assert.equal(folder2.attrs.start, undefined, 'copied folder stays a layer group with no start of its own');
  assert.equal(folder2.attrs.duration, undefined);
  assert.deepEqual(
    folder2.children.map((c) => [c.id, c.attrs.start]),
    [
      ['a-3', '{5}'],
      ['b-2', '{6}'],
    ],
  );
});
