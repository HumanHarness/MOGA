// A file named in TSX by its path, and moved (ops/media-follow.ts): by MOGA, by hand, relinked, or moved while a name of
// its old place was on its way. Whatever moved it, every element that showed it shows it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { createContext } from '../ops/context.ts';
import { checkpoint } from '../ops/history.ts';
import { followMoves } from '../ops/media-follow.ts';
import { mediaTable } from '../ops/media-ids.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { tmpProject } from './helpers.ts';
import { seeded } from './large-project.ts';

const open = () => {
  const ctx = createContext(tmpProject());
  after(() => ctx.renderer.close());
  const { dir } = ctx.project;
  const at = (rel: string) => path.join(dir, rel);
  return {
    ctx,
    dir,
    at,
    run: (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx),
    write: (rel: string, text: string) => (fs.mkdirSync(path.dirname(at(rel)), { recursive: true }), fs.writeFileSync(at(rel), text)),
    read: (rel: string) => fs.readFileSync(at(rel), 'utf8'),
    /** what each element of the film shows: the bytes of the file it names */
    shows: async (rel: string) => {
      const s = await compileTsx(dir, rel);
      assert.ok(s.composition, JSON.stringify(s.diagnostics));
      return Object.fromEntries(
        (s.files ?? []).map((f) => [f.element, fs.existsSync(path.resolve(dir, f.name)) ? fs.readFileSync(path.resolve(dir, f.name), 'utf8') : null]),
      );
    },
  };
};
type Opened = ReturnType<typeof open>;
const bring = (p: Opened, name: string, words = name) => p.run('import_file', { name, data: Buffer.from(words).toString('base64') });
const film = (body: string, top = '') =>
  `${top}export default (\n  <Composition id="film" width={100} height={100} fps={30} duration={2}>\n${body}\n  </Composition>\n);\n`;

async function filmed(p: Opened) {
  const cup = await bring(p, 'cup.png');
  p.write(
    'compositions/film/card.tsx',
    'export const params = { photo: { type: "string", default: "media/cup.png" } };\nexport default () => (<Group id="card"><Image id="in" src={photo} w={10} h={10} /></Group>);\n',
  );
  p.write(
    'compositions/film.tsx',
    film(
      `    <Image id="own" src="media/cup.png" w={10} h={10} />
    <Image id="lead" src="/media/cup.png" w={10} h={10} />
    <Text id="words" text="media/cup.png" />
    <Card id="default" />
    <Card id="given" photo="media/cup.png" />`,
      'import Card from "./film/card.tsx";\n',
    ),
  );
  return cup;
}
const EVERY = { own: 'cup.png', lead: 'cup.png', 'default/in': 'cup.png', 'given/in': 'cup.png' };

test('move_media: every film and part names the file where it is; undo and restore go past the move and keep it so', async () => {
  const p = open();
  const cup = await filmed(p);
  const commit = checkpoint(p.ctx.project);
  await p.run('set_tsx_attr', { path: 'compositions/film.tsx', element: 'own', attr: 'w', value: '{20}' });
  await p.run('move_media', { media: cup.src, to: 'media/drinks/' });
  assert.deepEqual(await p.shows('compositions/film.tsx'), EVERY);
  // words a person reads are not a name
  assert.match(p.read('compositions/film.tsx'), /text="media\/cup\.png"/);
  const moved = p.read('compositions/film.tsx');
  // the last change to take back is the one before the move
  await p.run('undo', {});
  assert.match(p.read('compositions/film.tsx'), /id="own"[^>]*w=\{10\}/);
  assert.deepEqual(await p.shows('compositions/film.tsx'), EVERY);
  await p.run('redo', {});
  assert.equal(p.read('compositions/film.tsx'), moved);
  await p.run('restore', { commit });
  assert.match(p.read('compositions/film.tsx'), /id="own"[^>]*w=\{10\}/);
  assert.deepEqual(await p.shows('compositions/film.tsx'), EVERY);
});

test('a file moved by hand is found again, and one that is gone is listed and relinked', async () => {
  const p = open();
  await filmed(p);
  fs.renameSync(p.at('media/cup.png'), p.at('media/mug.png'));
  assert.deepEqual(await p.run('missing_media', {}), []);
  assert.deepEqual(await p.shows('compositions/film.tsx'), EVERY);
  fs.rmSync(p.at('media/mug.png'));
  const gone = await p.run('missing_media', {});
  assert.deepEqual(
    gone.map((m: any) => [m.path, m.uses]),
    [['media/mug.png', [{ composition: 'film', elements: ['own', 'lead', 'given'] }]]],
  );
  await p.run('relink_media', { media: gone[0].src, data: Buffer.from('tea').toString('base64'), name: 'tea.png' });
  assert.deepEqual(new Set(Object.values(await p.shows('compositions/film.tsx'))), new Set(['tea']));
  assert.deepEqual(await p.run('missing_media', {}), []);
});

test('a file with no id that is gone is relinked by its path', async () => {
  const p = open();
  p.write('compositions/film.tsx', film('    <Image id="a" src="media/lost.png" w={10} h={10} />'));
  const [m] = await p.run('missing_media', {});
  await p.run('relink_media', { media: m.src, data: Buffer.from('found').toString('base64'), name: 'found.png' });
  assert.deepEqual(await p.shows('compositions/film.tsx'), { a: 'found' });
});

test('an old place that another file took means that file', async () => {
  const p = open();
  const cup = await filmed(p);
  await p.run('move_media', { media: cup.src, to: 'media/drinks/' });
  p.write('media/cup.png', 'another');
  p.write('compositions/late.tsx', film('    <Image id="a" src="media/cup.png" w={10} h={10} />'));
  followMoves(p.dir);
  assert.deepEqual(await p.shows('compositions/late.tsx'), { a: 'another' });
});

test('two files at one place in turn, both moved on: each element keeps its own', async () => {
  const p = open();
  await bring(p, 'cup.png', 'first');
  p.write('compositions/film.tsx', film('    <Image id="a" src="media/cup.png" w={10} h={10} />'));
  await p.run('move_media', { media: 'media/cup.png', to: 'media/one/' });
  await bring(p, 'cup.png', 'second');
  p.write('compositions/film.tsx', p.read('compositions/film.tsx').replace('  </Comp', '    <Image id="b" src="media/cup.png" w={10} h={10} />\n  </Comp'));
  await p.run('move_media', { media: 'media/cup.png', to: 'media/two/' });
  assert.deepEqual(await p.shows('compositions/film.tsx'), { a: 'first', b: 'second' });
});

test('random moves, names of old places coming late: each element shows the file it was given', async () => {
  const first = Number(process.env.SEED ?? 1);
  for (let seed = first; seed < first + (process.env.SEED ? 1 : 12); seed++) {
    const p = open();
    const r = seeded(seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    const ids: string[] = [];
    for (let k = 0; k < 3; k++) ids.push((await bring(p, `f${k}.png`)).id);
    const real = new Map(ids.map((id) => [id, mediaTable(p.dir)[id]!.path]));
    const want: Record<string, string> = {};
    for (let step = 0; step < 14; step++) {
      const id = pick(ids);
      const now = real.get(id)!;
      const kind = r();
      if (kind < 0.5) {
        // a name of any place MOGA had it at, from a copy that has not heard of the last moves, or of where it is
        const e0 = mediaTable(p.dir)[id]!;
        const places = [...(e0.was ?? []), e0.path, now];
        const e = `e${step}`;
        const text = fs.existsSync(p.at('compositions/film.tsx')) ? p.read('compositions/film.tsx') : film('    <Rect id="ground" w={1} h={1} />');
        p.write('compositions/film.tsx', text.replace('  </Composition>', `    <Image id="${e}" src="${pick(places)}" w={10} h={10} />\n  </Composition>`));
        want[e] = `f${ids.indexOf(id)}.png`;
        followMoves(p.dir);
        // moved by hand before anything named it: found once something does
        await p.run('lint', { composition: 'film', render: false });
      } else {
        const to = `media/${pick(['a', 'b', 'c'])}/${step}.png`;
        if (kind < 0.8) await p.run('move_media', { media: `media:${id}`, to });
        else {
          fs.mkdirSync(path.dirname(p.at(to)), { recursive: true });
          fs.renameSync(p.at(now), p.at(to));
          await p.run('missing_media', {});
        }
        real.set(id, to);
      }
      if (Object.keys(want).length) assert.deepEqual(await p.shows('compositions/film.tsx'), want, `SEED=${seed} step ${step}`);
    }
  }
});
