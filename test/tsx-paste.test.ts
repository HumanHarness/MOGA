// paste_elements, paste_keyframes and slip_elements on a TSX composition (ops/registry/tsx-paste.ts): copies keep their
// times to each other and take ids of their own; keyframes go at the playhead; a video shows from further in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={10}>
    <Group id="card">
      <Rect id="plate" start={1} duration={2} w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Video id="clip" src="media/a.mp4" offset={1} start={2} duration={2} />
  </Composition>
);
`;

/** When a layer starts: a group has no time, so what is in it says. */
const startOf = (c: TsxEl) => (c.tag === 'Group' ? c.children[0]! : c).attrs.start;

/** A pasted group's children, which now start at `at`, put back to where the source has them. */
const from = (c: TsxEl, at: number) =>
  c.children.map((k) => {
    assert.equal(k.attrs.start, `{${at}}`);
    return { ...k, attrs: { ...k.attrs, start: '{1}' } };
  });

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
    root().children.map((c) => [c.id, startOf(c), c.children.map((k) => k.id).join()]),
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

test('slip_elements moves a clip through its source at the speed it plays, so the frame `by` in comes first', async () => {
  const slipped = async (attrs: string, by: number) => {
    const { run, dir } = project();
    const file = path.join(dir, 'compositions', 'film.tsx');
    fs.writeFileSync(file, SOURCE.replace('offset={1}', `offset={1} ${attrs}`));
    return ((await run('slip_elements', { elements: ['clip'], by })) as { elements: { in: number }[] }).elements[0]!.in;
  };
  assert.equal(await slipped('speed={2}', 12), 1.8);
  assert.equal(await slipped('speed={0.5}', -12), 0.8);
  // a ramp: what it plays in those frames, 0.5 s at 1 rising to 2
  assert.equal(await slipped('speed={[{ at: 0, value: 1 }, { at: 0.5, value: 2 }]}', 15), 1.75);
  // a still frame plays nothing: another frame of its source is shown
  assert.equal(await slipped('speed={0}', 15), 1.5);
  await assert.rejects(slipped('time={[{ at: 0, value: 0 }, { at: 1, value: 2 }]}', 15), /remapped/);
});

test('cut keeps a TSX source version for repeated pastes and refuses a node before deleting it', async () => {
  const { run, root, ctx } = project();
  const before = root();
  await assert.rejects(run('delete_elements', { elements: ['card/plate'], cut: true }), /inside/);
  assert.deepEqual(root(), before);
  const cut = await run('delete_elements', { elements: ['clip', 'card'], cut: true });
  assert.ok(cut && typeof cut === 'object' && 'fromVersion' in cut && typeof cut.fromVersion === 'string');
  assert.equal(root().children.length, 0);
  const paste = { elements: ['clip', 'card'], fromVersion: cut.fromVersion, at: 3 };
  await run('paste_elements', paste);
  assert.deepEqual(
    root().children.map((c) => [c.id, startOf(c)]),
    [
      ['card', '{3}'],
      ['clip', '{4}'],
    ],
  );
  assert.deepEqual(from(root().children[0]!, 3), before.children[0]!.children);
  await run('paste_elements', { ...paste, at: 6 });
  assert.deepEqual(
    root().children.map((c) => c.id),
    ['card', 'clip', 'card-2', 'clip-2'],
  );
  for (let n = 0; n < 3; n++) await registry.run('undo', {}, ctx);
  assert.deepEqual(root(), before);
});

test('a copied layer survives deletion and a stale cut or split leaves a changed file intact', async () => {
  const { run, root } = project();
  await run('paste_elements', { elements: ['card'], at: 4 });
  const rows = await run('timeline_rows', {});
  assert.ok(rows && typeof rows === 'object' && 'version' in rows && typeof rows.version === 'string');
  const before = root().children[0]!;
  await run('delete_elements', { elements: ['card'] });
  const after = root();
  await assert.rejects(run('delete_elements', { elements: ['clip'], cut: true, base: rows.version }), /changed/);
  await assert.rejects(run('split_element', { element: 'clip', at: 3, base: rows.version }), /changed/);
  assert.deepEqual(root(), after);
  await run('paste_elements', { elements: ['card'], fromVersion: rows.version, at: 6 });
  assert.deepEqual(from(root().children.at(-1)!, 6), before.children);
});

test('a locked layer cannot be moved, trimmed, slipped, split, deleted or cut as part of a selection (#1844)', async () => {
  const { run, root, dir } = project();
  fs.writeFileSync(
    path.join(dir, 'compositions/film.tsx'),
    SOURCE.replace('id="card"', 'id="card" locked={true}').replace('id="clip"', 'id="clip" locked={true}'),
  );
  const before = root();
  const locked = { code: 'element/locked' };
  await assert.rejects(run('move_elements', { elements: ['card'], by: 30 }), locked);
  await assert.rejects(run('trim_elements', { elements: ['card'], edge: 'tail', by: '-10f' }), locked);
  await assert.rejects(run('trim_elements', { elements: ['card'], edge: 'head', to: 1.5 }), locked);
  await assert.rejects(run('slip_elements', { elements: ['clip'], by: 30 }), locked);
  await assert.rejects(run('delete_elements', { elements: ['card'] }), locked);
  await assert.rejects(run('delete_elements', { elements: ['clip', 'card'], cut: true }), locked);
  await assert.rejects(run('split_element', { element: 'card', at: 2 }), locked);
  assert.deepEqual(root(), before);
  // its values may still be set
  await run('set_layers', { elements: ['card'], label: 'red' });
});

test('a trim or slip worked out before another changed the file is refused (#1844)', async () => {
  const { run, root } = project();
  // a version is there once the project has a change
  await run('move_elements', { elements: ['card'], by: 0 });
  const base = ((await run('timeline_rows', {})) as { version: string }).version;
  assert.equal(typeof base, 'string');
  await run('move_elements', { elements: ['card'], by: 15 });
  const after = root();
  await assert.rejects(run('trim_elements', { elements: ['clip'], edge: 'tail', by: '-10f', base }), { code: 'timeline/changed' });
  await assert.rejects(run('slip_elements', { elements: ['clip'], by: 10, base }), { code: 'timeline/changed' });
  assert.deepEqual(root(), after);
  // worked out on the file as it is now
  const now = ((await run('timeline_rows', {})) as { version: string }).version;
  await run('trim_elements', { elements: ['clip'], edge: 'tail', by: '-10f', base: now });
});
