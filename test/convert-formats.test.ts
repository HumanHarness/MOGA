// A TSX project of an earlier format as this MOGA takes it: moved on disk by the command line and the cloud, read as
// today's from a copy that may not be written, its own components with it, and one a newer MOGA wrote refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { REPO } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { Converted } from '../ops/registry/convert-project.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { FORMAT } from '../core/format-version.ts';
import { sourceFiles } from '../ops/engine-preview.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { tsxFiles } from '../ops/tsx-files.ts';
import { copyInto } from '../ops/exchange.ts';
import { runOn } from '../hub/engine/run.ts';
import { applyAll, formatFile, parseFile, type Files } from '../core/sync-patch.ts';

test("a TSX project of format 2.0 is written in today's once: a text without a width stands where it stood", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'two', format: '2.0' }));
  const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Text id="one" text="Left" x={160} y={40} align="left" />
    <Text id="two" text={"Two\\nlines"} x={160} y={120} align="right" />
    <Text id="boxed" text="Boxed" x={160} y={160} w={200} align="left" />
  </Composition>
);
`;
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  const ctx = createContext(dir);
  const r = (await registry.run('convert_project', {}, ctx)) as Converted;
  assert.deepEqual(r.migrated, {
    from: '2.0',
    to: FORMAT,
    files: ['compositions/film.tsx'],
  });
  const [one, two, boxed] = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!.children;
  assert.equal(one!.attrs.align, undefined);
  assert.deepEqual([two!.attrs.align, two!.attrs.anchorX], ['"right"', '"50%"']);
  assert.deepEqual([boxed!.attrs.align, boxed!.attrs.anchorX], ['"left"', undefined]);
  assert.equal(((await registry.run('convert_project', {}, ctx)) as Converted).migrated, undefined);
});

/** A project of format 2.0 with texts the move to today's changes, in a folder of its own. */
function twoPointOh(format = '2.0', more: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'two', format, ...more }));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Text id="one" text="Left" x={160} y={40} align="left" />
    <Text id="two" text={"Two\\nlines"} x={160} y={120} align="right" />
  </Composition>
);
`,
  );
  return dir;
}

const cli = (dir: string, ...args: string[]) =>
  promisify(execFile)(process.execPath, [path.join(REPO, 'cli/moga.ts'), ...args, '--project', dir, '--json'], {
    env: { PATH: process.env.PATH!, HOME: process.env.HOME!, MOGA_HOME: process.env.MOGA_HOME!, TMPDIR: process.env.TMPDIR ?? '' },
  });

test("a command on a 2.0 project moves it to today's first, so it draws what the Studio would", async () => {
  const opened = twoPointOh();
  await registry.run('convert_project', {}, createContext(opened));
  const dir = twoPointOh();
  await cli(dir, 'lint', '--input', JSON.stringify({ composition: 'film' })).catch((e: { stdout?: string }) => e);
  assert.equal(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), fs.readFileSync(path.join(opened, 'compositions', 'film.tsx'), 'utf8'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, FORMAT);
});

test('a project a newer MOGA wrote is neither moved nor marked older, and says why', async () => {
  const dir = twoPointOh('9.0');
  const film = fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8');
  await assert.rejects(registry.run('convert_project', {}, createContext(dir)), /format 9\.0, newer than this MOGA/);
  await assert.rejects(cli(dir, 'lint', '--input', JSON.stringify({ composition: 'film' })), /format 9\.0, newer than this MOGA/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).format, '9.0');
  assert.equal(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'), film);
});

test("a read-only copy of a 2.0 project is read and drawn as today's in memory, and nothing on disk changes", async () => {
  const opened = twoPointOh();
  await registry.run('convert_project', {}, createContext(opened));
  const moved = fs.readFileSync(path.join(opened, 'compositions', 'film.tsx'), 'utf8');
  // a view of a public link: nothing in it may change (ops/live-sync.ts readOnlyWhy)
  const view = {
    hub: 'https://hub.invalid',
    token: 't',
    project: 'p',
    name: 'two',
    include: [],
    allow_copy: false,
    allow_download: false,
    size: 0,
    opened: '',
  };
  const dir = twoPointOh('2.0', { view });
  const film = path.join(dir, 'compositions', 'film.tsx');
  const before = [fs.readFileSync(film, 'utf8'), fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')];
  // what the engine is given (the preview, a render, the stage page)
  const { entry, files } = sourceFiles(film);
  assert.equal(files[entry], moved);
  assert.equal(JSON.parse(Object.entries(files).find(([k]) => k.endsWith('/moga.json'))![1]).format, FORMAT);
  // what the editor reads (info, the timeline, the code panel)
  const read = readTsx(dir, 'compositions/film.tsx');
  assert.equal(read.text, moved);
  assert.equal(read.tree.root[0]!.children.find((c) => c.id === 'one')!.attrs.align, undefined);
  // a command runs instead of being refused
  const ran = await cli(dir, 'lint', '--input', JSON.stringify({ composition: 'film' }));
  assert.equal(JSON.parse(ran.stdout).errors, 0);
  assert.ok(ran.stderr.includes(`read as ${FORMAT} in memory`));
  assert.deepEqual([fs.readFileSync(film, 'utf8'), fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')], before);
});

test('a view of a project whose groups become files reads and draws those files, though they are not on disk', async () => {
  const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Group id="card" x={40} opacity={0.5}>
      <Text id="label" text={"Two\\nlines"} align="right" />
      <Rect id="plate" start={0.5} w={(t) => size("label").w} h={10} fill="#fff" />
    </Group>
  </Composition>
);
`;
  const made = (more: Record<string, unknown> = {}) => {
    const dir = twoPointOh('2.0', more);
    fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
    return dir;
  };
  const opened = made();
  await registry.run('convert_project', {}, createContext(opened));
  const files = tsxFiles(opened);
  assert.ok(files.length > 1, 'the group is in a file of its own');
  const view = made({ view: viewOf('two') });
  const drawn = sourceFiles(path.join(view, 'compositions', 'film.tsx')).files;
  assert.deepEqual(tsxFiles(view), files);
  for (const f of files) {
    const text = fs.readFileSync(path.join(opened, f), 'utf8');
    assert.equal(readTsx(view, f).text, text);
    assert.equal(drawn[path.join(view, f)], text);
  }
  const { tree } = readTsx(view, 'compositions/film.tsx');
  assert.equal(tree.importErrors, undefined);
  assert.deepEqual(Object.keys(tree.definitions ?? {}), Object.keys(readTsx(opened, 'compositions/film.tsx').tree.definitions ?? {}));
  assert.deepEqual(fs.readdirSync(path.join(view, 'compositions')), ['film.tsx']);
  assert.ok(!fs.existsSync(path.join(view, 'compositions', 'film')));
});

/** A project of `format` whose composition places a component of its own (components/label.tsx) that the move to
 * today's format changes. */
function withComponent(format: string, component: string, more: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.mkdirSync(path.join(dir, 'components'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'kit', format, ...more }));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    `import Label from '../components/label.tsx';
export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Label id="l" />
  </Composition>
);
`,
  );
  fs.writeFileSync(path.join(dir, 'components', 'label.tsx'), component);
  return dir;
}

/** A component in each older format, and what the move to today's makes of it. */
const COMPONENTS: [string, string, (moved: string) => void][] = [
  [
    '1.0',
    `export default function Label() {
  return (
    <Group id="card">
      <Group id="dot@time" start={1} duration={2}>
        <Ellipse id="dot" w={[{ at: 1, value: 10 }, { at: 2, value: 40 }]} h={10} fill="#fff" />
      </Group>
    </Group>
  );
}
`,
    // its clock group gone, its keys counted from the dot's own start
    (moved) => assert.match(moved, /<Group id="card">\s*<Ellipse id="dot"[^>]*start=\{1\}[^>]*\/>\s*<\/Group>/),
  ],
  [
    '2.0',
    `export default function Label() {
  return <Text id="t" text="Left" x={10} y={10} align="left" />;
}
`,
    // a one-line text without a width drops the align that did nothing before 4.0
    (moved) => assert.match(moved, /<Text id="t" text="Left" x=\{10\} y=\{10\} \/>/),
  ],
];

const viewOf = (name: string) => ({
  hub: 'https://hub.invalid',
  token: 't',
  project: 'p',
  name,
  include: [],
  allow_copy: false,
  allow_download: false,
  size: 0,
  opened: '',
});

test("a project's own components move with it to today's format: when it is opened, read from a read-only copy, and imported", async () => {
  for (const [format, component, check] of COMPONENTS) {
    // opened (convert_project, as opening it runs it)
    const opened = withComponent(format, component);
    const r = (await registry.run('convert_project', {}, createContext(opened))) as Converted;
    assert.ok(r.migrated?.files.includes('components/label.tsx'), `${format}: ${JSON.stringify(r.migrated)}`);
    const moved = fs.readFileSync(path.join(opened, 'components', 'label.tsx'), 'utf8');
    check(moved);
    assert.equal(JSON.parse(fs.readFileSync(path.join(opened, 'moga.json'), 'utf8')).format, FORMAT);

    // a read-only copy: drawn as moved, nothing on disk changes
    const view = withComponent(format, component, { view: viewOf('kit') });
    const { files } = sourceFiles(path.join(view, 'compositions', 'film.tsx'));
    assert.equal(Object.entries(files).find(([k]) => k.endsWith('/components/label.tsx'))?.[1], moved, format);
    assert.equal(fs.readFileSync(path.join(view, 'components', 'label.tsx'), 'utf8'), component);
    // drawn in another language, its translations come beside the moved files
    const words = JSON.stringify({ film: {} });
    fs.mkdirSync(path.join(view, 'locales'));
    fs.writeFileSync(path.join(view, 'locales', 'zh.json'), words);
    const said = sourceFiles(path.join(view, 'compositions', 'film.tsx'), undefined, 'zh').files;
    assert.equal(Object.entries(said).find(([k]) => k.endsWith('/locales/zh.json'))?.[1], words, format);
    assert.equal(Object.entries(said).find(([k]) => k.endsWith('/components/label.tsx'))?.[1], moved, format);

    // imported into a project of today's format: the component comes in moved
    const src = withComponent(format, component);
    const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
    fs.mkdirSync(path.join(dst, 'compositions'));
    fs.writeFileSync(path.join(dst, 'moga.json'), JSON.stringify({ name: 'here', format: FORMAT }));
    const got = copyInto(createContext(src).project, createContext(dst).project, 'compositions', 'film');
    assert.deepEqual(got.components, ['components/label.tsx'], format);
    assert.equal(fs.readFileSync(path.join(dst, 'components', 'label.tsx'), 'utf8'), moved, format);
    // a second import finds the same component here, not a different one
    assert.deepEqual(copyInto(createContext(src).project, createContext(dst).project, 'compositions', 'film').warnings, [], format);
  }
});

test("an agent on a cloud project of format 2.0 edits it by today's rules only once it is moved, reads it as today's, and a newer one is refused", async (t) => {
  const old = process.env.MOGA_ENGINE_ROOT;
  process.env.MOGA_ENGINE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-calls-'));
  t.after(() => {
    if (old === undefined) delete process.env.MOGA_ENGINE_ROOT;
    else process.env.MOGA_ENGINE_ROOT = old;
  });
  const film = 'compositions/film.tsx';
  const files: Files = {
    'moga.json': { name: 'two', format: '2.0' },
    [film]: parseFile(film, fs.readFileSync(path.join(twoPointOh(), film), 'utf8')),
  };
  // a read is of the project as today's reads it, and sends nothing
  const read = await runOn(files, 'read_tsx', { path: film });
  assert.deepEqual(read.changes, []);
  assert.doesNotMatch((read.result as { text: string }).text, /align="left"/);
  // an edit sends the move with it, so its left alignment, written by today's rules, is kept
  const card = `export default (
  <Composition id="card" width={320} height={180} fps={30} duration={1}>
    <Text id="t" text="Left" x={10} y={10} align="left" />
  </Composition>
);
`;
  const { changes } = await runOn(files, 'put_composition', { name: 'card', tsx: card });
  applyAll(files, changes);
  assert.equal((files['moga.json'] as { format: string }).format, FORMAT);
  assert.doesNotMatch(formatFile(film, files[film]), /align="left"/);
  // its owner opens it
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-format-'));
  for (const [rel, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), formatFile(rel, v));
  }
  await registry.run('convert_project', {}, createContext(dir));
  const t4 = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'card.tsx'), 'utf8')).root[0]!.children[0]!;
  assert.equal(t4.attrs.align, '"left"');
  // a project a newer MOGA wrote is neither read nor edited by these rules
  const newer = { ...files, 'moga.json': { name: 'two', format: '9.0' } };
  await assert.rejects(runOn(newer, 'read_tsx', { path: film }), /format 9\.0, newer than this version of MOGA/);
  await assert.rejects(
    runOn(newer, 'put_composition', { name: 'more', tsx: card.replace('"card"', '"more"') }),
    /format 9\.0, newer than this version of MOGA/,
  );
});
