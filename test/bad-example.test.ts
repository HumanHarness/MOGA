// Good and bad examples of a composition written in TSX: what a mark keeps, when a bad one counts as back, and the guard
// that proves a rule still finds it (ops/registry/tsx-judge.ts, ops/registry/example-guard.ts). Fast: no picture (still=false).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { leftOut } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { livePaths } from '../ops/live-files.ts';
import { tsxNames } from '../ops/tsx-where.ts';
import { editFilm } from './film.ts';
import { filmProject } from './helpers.ts';

function film() {
  const ctx = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const mark = (input: Record<string, unknown>) => run('mark_example', { composition: 'teaser', verdict: 'bad', note: '不好看', still: false, ...input });
  const repeated = async (composition = 'teaser') =>
    (await run('lint', { composition })).issues.filter((x: any) => x.rule === 'example/repeat').map((x: any) => [x.element, x.example]);
  return { dir: ctx.project.dir, run, mark, repeated };
}

test('every part of a TSX film can be judged, and the mark says where it is and keeps the source judged', async () => {
  const { run, mark } = film();
  for (const [input, address] of [
    [{ scope: 'composition' }, 'teaser'],
    [{ scope: 'range', from: 2, to: 6 }, 'teaser@2s-6s'],
    [{ scope: 'frame', t: 6 }, 'teaser@6s'],
    [{ scope: 'element', element: 'team' }, 'teaser/team'],
    [{ scope: 'element', element: 'headline' }, 'teaser/headline'],
  ] as const) {
    const e = await mark(input);
    const listed = (await run('list_examples', {})).find((x: any) => x.id === e.id);
    assert.equal(listed.address, address);
    assert.equal(listed.gone, undefined, address);
    const { snapshot } = await run('get_example', { id: e.id });
    assert.match(snapshot.files[snapshot.file], /id="headline"/);
  }
});

test('part of an element is judged on the film clock and its own', async () => {
  const { mark } = film();
  const e = await mark({ scope: 'element', element: 'card2', from: 3.866667, to: 4.866667 });
  assert.deepEqual(e.local, { from: 1, to: 2 });
  await assert.rejects(mark({ scope: 'element', element: 'card2', from: 0, to: 1 }), /inside card2/);
  await assert.rejects(mark({ scope: 'element', element: 'nope' }), (err: any) => err.code === 'element/missing');
});

test('a bad element fails lint while it looks the same, under any name, until it is changed', async () => {
  const { dir, run, mark, repeated } = film();
  const e = await mark({ scope: 'element', element: 'cta' });
  assert.deepEqual(await repeated(), [['cta', e.id]]);
  editFilm(dir, (s) => s.replace('id="cta"', 'id="button"'));
  assert.deepEqual(await repeated(), [['button', e.id]]);
  assert.deepEqual((await run('check_examples', {})).repeated, [{ composition: 'teaser', example: e.id, element: 'button' }]);
  editFilm(dir, (s) => s.replace('w={480}\n        x={960}', 'w={500}\n        x={960}'));
  assert.deepEqual(await repeated(), []);
  assert.equal((await run('check_examples', { composition: 'teaser' })).verdict, 'pass');
});

test('a guard is proved on what was judged, with the components it had then', async () => {
  const { dir, run, mark } = film();
  const badge = path.join(dir, 'components/badge.tsx');
  const source = (attr: string) =>
    `export default (\n  <Composition id="badge" width={80} height={80} fps={30} duration={3}>\n    <Rect id="dot" x={0} y={0} w={40} h={40} ${attr} />\n  </Composition>\n);\n`;
  fs.mkdirSync(path.dirname(badge), { recursive: true });
  fs.writeFileSync(badge, source('colour="#ff0000"'));
  editFilm(dir, (s) =>
    s
      .replace('export const meta', "import Badge from '../components/badge.tsx';\n\nexport const meta")
      .replace('<Rect id="kicker"', '<Badge id="badge" x={100} y={100} />\n      <Rect id="kicker"'),
  );
  const found = (await run('lint', { composition: 'teaser' })).issues;
  assert.ok(
    found.some((x: any) => x.rule === 'unknown-prop'),
    JSON.stringify(found),
  );
  const e = await mark({ scope: 'composition' });
  fs.writeFileSync(badge, source('fill="#ff0000"'));
  const left = (await run('lint', { composition: 'teaser' })).issues;
  assert.ok(!left.some((x: any) => x.rule === 'unknown-prop'), JSON.stringify(left));

  const proof = await run('guard_example', { id: e.id, rule: 'unknown-prop' });
  assert.equal(proof.caught, true);
  assert.deepEqual(
    (await run('check_examples', {})).guarded.map((g: any) => [g.id, g.caught]),
    [[e.id, true]],
  );
  assert.deepEqual(fs.readdirSync(path.join(dir, 'compositions')), ['teaser.tsx']);
});

test('no list, live sync or upload takes the files a guard is proved on, and being itself proves nothing', async (t) => {
  const { dir, run, mark } = film();
  const e = await mark({ scope: 'element', element: 'cta' });
  const written: string[] = [];
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (...args: Parameters<typeof write>) => {
    write(...args);
    const rel = path.relative(dir, String(args[0]));
    if (!rel.includes(e.id) || rel.startsWith('library')) return;
    written.push(rel);
    assert.deepEqual(tsxNames(createContext(dir).project), ['teaser']);
    assert.ok(!livePaths(dir, () => true).includes(rel), `${rel} is live`);
    assert.ok(leftOut(rel), `${rel} is uploaded`);
  });
  assert.equal((await run('guard_example', { id: e.id, rule: 'example/repeat' })).caught, false);
  assert.ok(written.length);
});

test('a project rule guards an example only while it finds it in what was judged', async () => {
  const { dir, run, mark } = film();
  const rule = (max: number) => {
    fs.mkdirSync(path.join(dir, 'lint'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'lint/rules.json'), JSON.stringify({ rules: [{ id: 'short', tag: 'Rect', attr: 'h', max }] }));
  };
  const e = await mark({ scope: 'element', element: 'cta' });
  await assert.rejects(run('guard_example', { id: e.id, rule: 'short' }), /unknown rule/);
  rule(200); // finds the cards, not the button judged
  assert.equal((await run('guard_example', { id: e.id, rule: 'short' })).caught, false);
  rule(100);
  assert.equal((await run('guard_example', { id: e.id, rule: 'short' })).caught, true);
  fs.rmSync(path.join(dir, 'lint/rules.json'));
  assert.deepEqual(
    (await run('check_examples', {})).guarded.map((g: any) => [g.rule, g.caught]),
    [['project/short', false]],
  );
});

test('a good example of a TSX film is not made into a JSON template', async () => {
  const { run, mark } = film();
  const e = await mark({ scope: 'element', element: 'team', verdict: 'good' });
  await assert.rejects(run('promote_example', { id: e.id, name: 'trio' }), /component/);
});

test('the colour picker lists the tokens in the scheme the TSX film draws them in', async () => {
  const { dir, run } = film();
  const primary = async () => (await run('list_tokens', { composition: 'teaser' })).find((t: any) => t.ref === '{md.sys.color.primary}')?.value;
  const before = await primary();
  editFilm(dir, (s) => s.replace('<Composition id="teaser"', '<Composition id="teaser" seed="#006e1c" theme="dark"'));
  assert.ok(before);
  assert.notEqual(await primary(), before);
});
