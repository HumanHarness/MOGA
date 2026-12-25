// apply_look (#2438): one caption's look and effect given to more texts, in scopes, in one write and one undo step.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';

const FILM = `export default (
  <Composition id="film" timeline="tracks" width={640} height={360} fps={30} duration={12}>
    <Track id="titles" sync={false}>
      <Text id="title" text="Coffee" x={320} y={60} size={48} start={0} duration={2} />
      <Image id="logo" src="media/logo.png" start={2} duration={2} />
    </Track>
    <Track id="captions">
      <Text id="c1" text="First" x={320} y={320} size={30} font="Inter" unitY={[{ at: 0, value: 40 }, { at: 0.4, value: 0 }]} start={0} duration={2} />
      <Text id="c2" text="Second" x={320} y={320} size={24} start={2} duration={2} />
      <Text id="c3" text="Third" x={320} y={320} size={24} color="#ff0000" start={4} duration={2} />
    </Track>
    <Track id="captions-2">
      <Text id="d1" text="Over it" x={320} y={280} size={24} start={1} duration={2} />
    </Track>
  </Composition>
);
`;
const OTHER = `export default (
  <Composition id="other" width={640} height={360} fps={30} duration={4}>
    <Text id="hello" text="Hello" x={100} y={100} size={36} />
  </Composition>
);
`;

function project(other = OTHER, film = FILM) {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  fs.writeFileSync(path.join(dir, 'compositions', 'other.tsx'), other);
  const ctx = createContext(dir);
  const run = (name: string, i: Record<string, unknown>) => registry.run(name, { composition: 'film', ...i }, ctx) as Promise<Record<string, any>>;
  const read = (name = 'film') => fs.readFileSync(path.join(dir, 'compositions', `${name}.tsx`), 'utf8');
  const attrs = (id: string, name = 'film') => {
    const find = (els: TsxEl[]): TsxEl | undefined => els.flatMap((e) => (e.id === id ? [e] : [find(e.children) ?? []].flat()))[0];
    return find(parseTsx(read(name)).root)!.attrs;
  };
  return { run, read, attrs };
}

// c1 has an entrance: each unit rises from 40 px below, counted from the text's own start
test("a caption's entrance and look reach the rest of its track, not its words or times, and one undo takes it back", async () => {
  const p = project();
  const before = p.read();
  const r = await p.run('apply_look', { from: 'c1', scope: 'track' });
  assert.equal(r.changed, 2);
  for (const id of ['c2', 'c3']) {
    assert.equal(p.attrs(id).unitY, p.attrs('c1').unitY);
    assert.equal(p.attrs(id).size, p.attrs('c1').size);
  }
  assert.equal(p.attrs('c3').color, undefined, 'a value the source has not set is taken away: the look is the same');
  assert.notEqual(p.attrs('c2').text, p.attrs('c1').text);
  assert.notEqual(p.attrs('c2').start, p.attrs('c1').start);
  assert.notEqual(p.attrs('title').size, p.attrs('c1').size, 'a text on another track keeps its look');
  assert.notEqual(p.attrs('d1').size, p.attrs('c1').size);
  await p.run('undo', {});
  assert.equal(p.read(), before);
});

test('every captions track in the composition, or only some texts, or one attribute across the project', async () => {
  const p = project();
  await p.run('apply_look', { from: 'c1', scope: 'tracks' });
  assert.equal(p.attrs('d1').font, p.attrs('c1').font);
  assert.equal(p.attrs('title').font, undefined, 'a track holding a text among other things is not a captions track');

  const q = project();
  await q.run('apply_look', { from: 'c1', elements: ['c3'] });
  assert.equal(q.attrs('c3').size, q.attrs('c1').size);
  assert.notEqual(q.attrs('c2').size, q.attrs('c1').size);

  await assert.rejects(q.run('apply_look', { from: 'c1', scope: 'project' }), /attrs/);
  const dry = await q.run('apply_look', { from: 'c1', scope: 'project', attrs: ['size'], dry: true });
  assert.ok(dry.compositions.some((c: { composition: string }) => c.composition === 'other'));
  assert.notEqual(q.attrs('hello', 'other').size, q.attrs('c1').size, 'a dry run writes nothing');
  const [film, other] = [q.read(), q.read('other')];
  await q.run('apply_look', { from: 'c1', scope: 'project', attrs: ['size'] });
  assert.equal(q.attrs('hello', 'other').size, q.attrs('c1').size);
  assert.notEqual(q.attrs('hello', 'other').x, q.attrs('c1').x, 'only the attribute named');
  await q.run('undo', {});
  assert.deepEqual([q.read(), q.read('other')], [film, other], 'one undo takes back every composition it wrote');
});

test('a locked text is passed over in a scope and named in the answer', async () => {
  const p = project(OTHER.replace('size={36} />', 'size={36} locked={true} />'));
  const other = p.read('other');
  const r = await p.run('apply_look', { from: 'c1', scope: 'project', attrs: ['size'] });
  assert.deepEqual(r.locked, [{ composition: 'other', element: 'hello' }]);
  assert.equal(p.read('other'), other);
  assert.equal(p.attrs('c2').size, p.attrs('c1').size);
});

test('a text named on a locked track is refused, and nothing is written', async () => {
  const p = project(OTHER, FILM.replace('<Track id="captions-2">', '<Track id="captions-2" locked={true}>'));
  const film = p.read();
  await assert.rejects(p.run('apply_look', { from: 'c1', elements: ['c2', 'd1'] }), /d1.*locked/);
  assert.equal(p.read(), film);
});

test('the Studio names the composition by its file and the texts by their track', async () => {
  const p = project();
  const r = await p.run('apply_look', { composition: 'compositions/film.tsx', from: 'captions/c1', scope: 'tracks' });
  assert.equal(r.changed, 3);
  assert.equal(p.attrs('d1').font, p.attrs('c1').font);
});

test("each text keeps its own switches and parent: the source's are not given, the target's are not taken away", async () => {
  const p = project(
    OTHER,
    FILM.replace('<Text id="c1" text="First"', '<Text id="c1" off={true} label="red" parent="c3" text="First"').replace(
      '<Text id="c2" text="Second"',
      '<Text id="c2" off={true} label="blue" text="Second"',
    ),
  );
  await p.run('apply_look', { from: 'c1', scope: 'track' });
  assert.equal(p.attrs('c2').size, p.attrs('c1').size, 'the look is given');
  assert.deepEqual([p.attrs('c2').off, p.attrs('c2').label], ['{true}', '"blue"']);
  assert.deepEqual([p.attrs('c3').off, p.attrs('c3').label, p.attrs('c3').parent], [undefined, undefined, undefined]);
});

test('a look with a shared value: shared in its own file, written out in another, and texts outside the scope keep theirs', async () => {
  const p = project(
    `const fade = 0.1;\n${OTHER.replace('size={36}', 'size={36} opacity={fade}')}`,
    `const fade = [{ at: 0, value: 0 }, { at: 1, value: 1 }];\nconst big = 80;\n${FILM.replace('size={30}', 'size={30} opacity={fade}')
      .replace('y={60} size={48}', 'y={60} size={big}')
      .replace('text="Second" x={320} y={320} size={24}', 'text="Second" x={320} y={320} size={big}')}`,
  );
  // c2 names a value the title shares: c2 alone takes the look's
  await p.run('apply_look', { from: 'c1', elements: ['c2'] });
  assert.equal(p.attrs('c2').size, p.attrs('c1').size);
  assert.equal(p.attrs('c2').opacity, '{fade}');
  assert.equal(p.attrs('title').size, '{big}');
  assert.match(p.read(), /const big = 80;/);
  // the other file has a `fade` of its own
  await p.run('apply_look', { from: 'c1', scope: 'project', attrs: ['opacity'] });
  assert.match(p.read('other'), /const fade = 0\.1;/);
  assert.match(p.attrs('hello', 'other').opacity!, /at: 1, value: 1/);
});
