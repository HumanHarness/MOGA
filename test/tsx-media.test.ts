// A TSX composition names files by their paths (ops/tsx-media.ts): what import_file answers as src is written as it is,
// and a name nothing is found at is said by lint and by the answer to the edit, with the path to write.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { compileNote } from '../ops/open-chats.ts';
import { runOn } from '../hub/engine/run.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { addLater } from '../ops/media-later.ts';
import { tmpProject } from './helpers.ts';
import { FORMAT } from '../core/format-version.ts';
import { seeded } from './large-project.ts';

// the Hub's engine writes each call's project here, not at the worker's own root
process.env.MOGA_ENGINE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-engine-'));
const ctx = createContext(tmpProject());
const { dir } = ctx.project;
after(() => {
  fs.rmSync(process.env.MOGA_ENGINE_ROOT!, { recursive: true, force: true });
  return ctx.renderer.close();
});
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const bring = (name: string) => run('import_file', { name, data: Buffer.from(name).toString('base64') });

const film = (body: string, top = '') => `${top}export default (
  <Composition id="film" width={100} height={100} fps={30} duration={2}>
${body}
  </Composition>
);
`;
const REL = 'compositions/film.tsx';
const write = (text: string) => fs.writeFileSync(path.join(dir, REL), text);
type Issue = { rule: string; severity: string; element?: string; message: string; fix: string };
/** What lint says of the film's files; the film itself has to compile. */
const media = async () => {
  const { issues } = (await run('lint', { composition: 'film', render: false })) as { issues: Issue[] };
  const own = issues.filter((i) => i.rule.startsWith('media/'));
  assert.deepEqual(
    issues.filter((i) => i.severity === 'error' && !own.includes(i)).map((i) => `${i.element}: ${i.message}; ${i.fix}`),
    [],
  );
  return own.map((i) => ({ rule: i.rule, element: i.element, fix: i.fix }));
};

test('what import_file answers as src is written as it is', async () => {
  const { src } = await bring('here.png');
  // a video linked where it lies, outside the project
  const far = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-far-')), 'far.mp4');
  spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=16x16:d=0.2', far]);
  const linked = await run('link_reference', { path: far });
  write(film(`    <Image id="a" src="${src}" w={10} h={10} />\n    <Video id="b" src="${linked.src}" w={10} h={10} />`));
  assert.deepEqual(await media(), []);
  assert.equal(await compileNote(dir, REL), '');
});

test('a name nothing is found at is said, with the path to write when the project has the file', async () => {
  const { id } = await bring('cup.png');
  fs.mkdirSync(path.join(dir, 'compositions/film'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'compositions/film/card.tsx'),
    'export const params = { photo: { type: "string", default: "media/cup.png" } };\nexport default ({ photo }) => (<Group id="card"><Image id="in" src={photo} w={10} h={10} /></Group>);\n',
  );
  write(
    film(
      `    <Image id="id" src="media:${id}" w={10} h={10} />
    <Image id="old" src="media/old/cup.png" w={10} h={10} />
    <Audio id="who" src="media:nobody" />
    <Image id="web" src="https://example.com/a.png" w={10} h={10} />
    <Card id="good" />
    <Card id="bad" photo="media/none.png" />`,
      'import Card from "./film/card.tsx";\n',
    ),
  );
  const said = await media();
  assert.deepEqual(
    said.map((f) => [f.rule, f.element, /media\/cup\.png/.test(f.fix)]),
    [
      ['media/unknown', 'id', true],
      ['media/missing', 'old', true],
      ['media/unknown', 'who', false],
      ['media/missing', 'bad/in', false],
    ],
  );
  const note = await compileNote(dir, REL);
  assert.match(note, /media\/cup\.png/);
  // the path it says is one that is found
  write(film(`    <Image id="id" src=${/src=("[^"]+")/.exec(said[0]!.fix)![1]} w={10} h={10} />`));
  assert.deepEqual(await media(), []);
});

test('a file still on its way is not said to be missing', async () => {
  write(film('    <Video id="v" src="media/coming.mp4" w={10} h={10} />'));
  assert.equal((await media()).length, 1);
  addLater(dir, [{ path: 'media/coming.mp4', size: 1e6, from: { hub: 'x' } as never }]);
  assert.deepEqual(await media(), []);
});

test('on the Hub, which has no media, only a name the project does not know is said', async () => {
  const body = [
    '    <Image id="here" src="media/logo.png" w={10} h={10} />',
    '    <Video id="linked" src="../footage/a.mp4" w={10} h={10} />',
    '    <Image id="typo" src="media/lgoo.png" w={10} h={10} />',
    '    <Image id="id" src="media:logo" w={10} h={10} />',
  ];
  const files = {
    'moga.json': { name: 'c', format: FORMAT },
    [REL]: film(body.join('\n')),
    'library/media.json': { logo: { path: 'media/logo.png', bytes: 9, hash: 'x' } },
  };
  const { result } = await runOn(files, 'lint', { composition: 'film' });
  const said = (result as { issues: Issue[] }).issues.filter((i) => i.rule.startsWith('media/'));
  assert.deepEqual(
    said.map((i) => i.element),
    ['typo', 'id'],
  );
  assert.match(said[1]!.fix, /media\/logo\.png/);
});

test('random films: exactly the elements whose files are not there are named', async () => {
  const first = Number(process.env.SEED ?? 1);
  for (let seed = first; seed < first + (process.env.SEED ? 1 : 12); seed++) {
    const r = seeded(seed);
    const names = await Promise.all(Array.from({ length: 4 }, (_, k) => bring(`s${seed}-${k}.png`)));
    const wrong = new Set<string>();
    const one = (id: string): string => {
      const f = names[Math.floor(r() * names.length)]!;
      const [src, ok] = [
        [f.src, true],
        [`/${f.path}`, true],
        [`media:${f.id}`, false],
        [`media/gone-${id}.png`, false],
      ][Math.floor(r() * 4)] as [string, boolean];
      if (!ok) wrong.add(id);
      return `<Image id="${id}" src="${src}" w={10} h={10} />`;
    };
    let n = 0;
    const some = (depth: number): string =>
      Array.from({ length: 1 + Math.floor(r() * 3) }, () => {
        const id = `e${n++}`;
        return depth && r() < 0.4 ? `<Group id="${id}">${some(depth - 1)}</Group>` : one(id);
      }).join('');
    write(film(some(2)));
    assert.deepEqual((await media()).map((f) => f.element?.split('/').pop()).sort(), [...wrong].sort(), `SEED=${seed}`);
  }
});
