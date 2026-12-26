// restore of one element of a TSX film (ops/registry/tsx-restore.ts): it alone goes back to a version, or to just
// before one; what was taken out comes back where it was, with the import it needs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { attrIn, editFilm, readFilm } from './film.ts';
import { filmProject } from './helpers.ts';

const open = () => {
  const ctx = createContext(filmProject());
  after(() => ctx.renderer.close());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  return {
    dir: ctx.project.dir,
    run,
    set: (layer: string, props: Record<string, unknown>) => run('set_props', { composition: 'teaser', layer, props }),
    last: async () => (await run('history', { limit: 1 }))[0].id as string,
    back: (commit: string, element: string, before?: boolean) => run('restore', { commit, composition: 'teaser', element, ...(before ? { before } : {}) }),
  };
};

test('an element goes back to a version and to just before it, and a later change to another stays', async () => {
  const { dir, set, last, back, run } = open();
  await set('headline', { text: 'one' });
  const one = await last();
  await set('logo', { text: 'Logo' });
  await set('headline', { text: 'two' });
  const r = await back(one, 'headline');
  assert.deepEqual([r.to, r.files], [one, ['compositions/teaser.tsx']]);
  assert.deepEqual([attrIn(dir, 'headline', 'text'), attrIn(dir, 'logo', 'text')], ['one', 'Logo']);
  await back(one, 'headline', true);
  assert.deepEqual([attrIn(dir, 'headline', 'text'), attrIn(dir, 'logo', 'text')], ['Team of Bots', 'Logo']);
  // it is a change of its own: undone like any other
  await run('undo', {});
  assert.equal(attrIn(dir, 'headline', 'text'), 'one');
  assert.deepEqual((await back(one, 'headline')).files, [], 'nothing to put back');
});

test('one deleted since comes back where it was, one that was not there yet is taken out', async () => {
  const { dir, set, last, back, run } = open();
  await set('headline', { text: 'one' });
  const was = readFilm(dir);
  const one = await last();
  await run('delete_elements', { composition: 'teaser', elements: ['card2'] });
  assert.doesNotMatch(readFilm(dir), /id="card2"/);
  await back(one, 'card2');
  assert.equal(readFilm(dir), was);
  // its group gone too: the group comes back whole by its own name, the element alone goes into the film
  await run('delete_elements', { composition: 'teaser', elements: ['team'] });
  await back(one, 'card2');
  assert.match(readFilm(dir), /\n    <Rect\s+id="card2"/);
  editFilm(dir, (s) => s.replace(/<Rect\s+id="kicker"/, '<Rect id="extra" h={10} w={10} />\n      $&'));
  await back(one, 'extra');
  assert.doesNotMatch(readFilm(dir), /id="extra"/);
});

test('one that comes back brings the import it needs, and is refused when that file is gone', async () => {
  const { dir, last, back, set } = open();
  const badge = path.join(dir, 'components/badge.tsx');
  fs.mkdirSync(path.dirname(badge), { recursive: true });
  fs.writeFileSync(badge, 'export default (\n  <Composition id="badge">\n    <Rect id="plate" w={80} h={40} />\n  </Composition>\n);\n');
  editFilm(dir, (s) =>
    s
      .replace('export const meta', "import Badge from '../components/badge.tsx';\n\nexport const meta")
      .replace(/<Rect\s+id="kicker"/, '<Badge id="tag" />\n      $&'),
  );
  await set('headline', { text: 'one' });
  const one = await last();
  editFilm(dir, (s) => s.replace(/import Badge[^\n]*\n\n?/, '').replace(/ *<Badge[^\n]*\n/, ''));
  await back(one, 'tag');
  assert.match(readFilm(dir), /import Badge from ["']\.\.\/components\/badge\.tsx["'];[\s\S]*<Badge id="tag" \/>\n {6}<Rect\s+id="kicker"/);
  editFilm(dir, (s) => s.replace(/import Badge[^\n]*\n\n?/, '').replace(/ *<Badge[^\n]*\n/, ''));
  fs.rmSync(badge);
  const now = readFilm(dir);
  await assert.rejects(back(one, 'tag'), /would not compile after this, so nothing was changed/);
  assert.equal(readFilm(dir), now);
});

test('a composition goes back with its parts, and the rest of the project stays', async () => {
  const { dir, run, last } = open();
  const part = path.join(dir, 'compositions/teaser/badge.tsx');
  const other = path.join(dir, 'compositions/other.tsx');
  const rect = (w: number) => `export default () => <Rect id="badge" h={10} w={${w}} />;\n`;
  const film = (w: number) =>
    `export default (\n  <Composition id="other" duration={1} fps={30} height={100} width={100}>\n    <Rect id="r" h={10} w={${w}} />\n  </Composition>\n);\n`;
  fs.mkdirSync(path.dirname(part), { recursive: true });
  const write = async (w: number) => {
    fs.writeFileSync(part, rect(w));
    fs.writeFileSync(other, film(w));
    await run('snapshot', { name: `width ${w}` });
    return last();
  };
  const one = await write(1);
  await write(2);
  const r = await run('restore', { commit: one, paths: ['compositions/teaser.tsx'] });
  assert.deepEqual(r.files, ['compositions/teaser/badge.tsx']);
  assert.equal(fs.readFileSync(part, 'utf8'), rect(1));
  assert.equal(fs.readFileSync(other, 'utf8'), film(2));
  // a part that was not there yet goes
  await run('restore', { commit: one, before: true, paths: ['compositions/teaser.tsx'] });
  assert.equal(fs.existsSync(part), false);
});
