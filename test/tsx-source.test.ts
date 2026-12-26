// A composition placed in another one on the timeline (core/tsx-source.ts, issue 2981): its row says which composition
// it is and where its whole length lies, and a trim stops at its first and last frame, on a layer composition and on a
// track, while a film that already runs past them can be trimmed back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { heldBySource } from '../core/tsx-source.ts';
import type { RowClip, TimelineRows } from '../core/timeline-edit-rpc.ts';

/** A film of 10 s at 30 fps that places `badge` (4 s) as `nest`, alone or on a track. */
function film(attrs: string, tracks = false) {
  const dir = tmpProject();
  const at = path.join(dir, 'compositions');
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(
    path.join(at, 'badge.tsx'),
    `export default (
  <Composition id="badge" width={640} height={360} fps={30} duration={4}>
    <Rect id="r" w={100} h={100} x={0} y={0} fill="#ff0000" />
  </Composition>
);
`,
  );
  const nest = `<Badge id="nest" ${attrs} />`;
  const file = path.join(at, 'film.tsx');
  fs.writeFileSync(
    file,
    `import Badge from './badge.tsx';

export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={10}${tracks ? ' timeline="tracks"' : ''}>
    ${tracks ? `<Track id="v1">${nest}</Track>` : nest}
  </Composition>
);
`,
  );
  const ctx = createContext(dir);
  const run = (name: string, i: Record<string, unknown> = {}) => registry.run(name, { composition: 'film', ...i }, ctx);
  const clip = async (): Promise<RowClip> => ((await run('timeline_rows')) as TimelineRows).rows[0]!.clips[0]!;
  const trim = (edge: 'head' | 'tail', by: string, more = {}) => run('trim_elements', { elements: ['nest'], edge, by, ...more });
  return { file, clip, trim };
}
const past = { code: 'timeline/source_bounds' };

for (const tracks of [false, true])
  test(`a nested composition's clip says where its whole length lies, and a trim stops at its ends (${tracks ? 'a track' : 'a layer'})`, async () => {
    const f = film('start={2} duration={2} offset={1}', tracks);
    const c = await f.clip();
    assert.equal(c.composition, 'badge');
    assert.deepEqual(c.source, { start: 1, end: 5 });
    const before = fs.readFileSync(f.file, 'utf8');
    await assert.rejects(f.trim('tail', '31f'), past);
    await assert.rejects(f.trim('head', '-31f'), past);
    assert.equal(fs.readFileSync(f.file, 'utf8'), before, 'a refusal writes nothing');
    await f.trim('tail', '30f');
    await f.trim('head', '-30f');
    const whole = await f.clip();
    assert.deepEqual([whole.start, whole.end, whole.source], [1, 5, { start: 1, end: 5 }], 'its ends reached, its content where it was');
  });

test('a ripple trim on a track stops at the ends too', async () => {
  const f = film('start={2} duration={2} offset={1}', true);
  await assert.rejects(f.trim('head', '-31f', { ripple: true }), past);
  await assert.rejects(f.trim('tail', '31f', { ripple: true }), past);
  await f.trim('head', '-30f', { ripple: true });
  const c = await f.clip();
  assert.deepEqual([c.start, c.end, c.source], [2, 5, { start: 2, end: 6 }]);
});

test('its speed counts, and one whose speed is keyed is not held', async () => {
  const fast = film('start={1} duration={1} speed={2}');
  assert.deepEqual((await fast.clip()).source, { start: 1, end: 3 });
  await fast.trim('tail', '30f');
  await assert.rejects(fast.trim('tail', '1f'), past);
  const keyed = film('start={1} duration={1} speed={[{ at: 0, value: 1 }, { at: 1, value: 2 }]}');
  assert.equal((await keyed.clip()).source, undefined);
  await keyed.trim('tail', '180f');
});

test('a clip already past the end is trimmed back, and never further out', async () => {
  const f = film('start={1} duration={8}');
  await assert.rejects(f.trim('tail', '1f'), past);
  await f.trim('tail', '-30f');
  assert.equal((await f.clip()).end, 8);
});

test('an edge dragged is held at the first and last frame, or where it is when it is past them', () => {
  const clip = { start: 2, end: 4, source: { start: 1, end: 5 } };
  assert.equal(heldBySource(clip, 'tail', 7, 30), 5);
  assert.equal(heldBySource(clip, 'head', 0, 30), 1);
  assert.equal(heldBySource(clip, 'tail', 4.5, 30), 4.5);
  assert.equal(heldBySource({ ...clip, end: 6 }, 'tail', 7, 30), 6);
  assert.equal(heldBySource({ ...clip, end: 6 }, 'tail', 5.5, 30), 5.5);
  assert.equal(heldBySource({ start: 2, end: 4 }, 'tail', 7, 30), 7);
});
