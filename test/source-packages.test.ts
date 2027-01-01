// Source packages (ops/source-packages.ts, docs/decisions/tsx-format.md#refs): components in the engine's format,
// packed from a folder, kept whole in a project's packages/<name>/ and recorded under the package's name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { contentHash, readAny, sha } from '../ops/package-format.ts';
import { records } from '../ops/packages.ts';
import { Project } from '../ops/project.ts';
import { importSource, packSource, sourceRecords, sourceStatus } from '../ops/source-packages.ts';
import { PACKS, sourcePackage } from '../scripts/official-package.ts';
import { previewTiming } from '../ops/tsx-components.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { FORMAT } from '../core/format-version.ts';
import { schedules } from './collaboration-seeds.ts';
import { tmpProject } from './helpers.ts';

test('a definition defaults missing or invalid clock fields independently', () => {
  const timing = (preview: unknown) =>
    previewTiming(
      parseTsx(`export const meta = ${JSON.stringify({ preview })};
export default function Box() {return <Rect id="box" w={100} h={100} />;}`),
    );
  assert.deepEqual(timing(undefined), { duration: 2, fps: 30 });
  assert.deepEqual(timing(null), { duration: 2, fps: 30 });
  assert.deepEqual(timing({ duration: '4', fps: 23.976 }), { duration: 2, fps: 23.976 });
  assert.deepEqual(timing({ duration: 0, fps: 48 }), { duration: 2, fps: 48 });
  assert.deepEqual(timing({ duration: 3.5, fps: 241 }), { duration: 3.5, fps: 30 });
});

const CALLOUTS = path.join(import.meta.dirname, '../engine/library/callouts');
const meta = { name: '@moga/callouts', version: '2.0.0', title: 'Callouts', description: 'Notes that point.' };

test('a folder of components in the engine format packs as a source package', () => {
  const { bytes, manifest } = packSource(CALLOUTS, meta);
  assert.equal(manifest.kind, 'source');
  assert.equal(manifest.engine, FORMAT);
  assert.deepEqual(manifest.components, ['arrow-note', 'chapter-card', 'hub-spokes', 'marker-text', 'step-flow']);
  const read = readAny(bytes);
  assert.equal(read.manifest.hash, manifest.hash);
  // each component's file, and with it the parts it places, in the folder named after it
  const files = Object.keys(read.files);
  assert.deepEqual(files.filter((f) => !f.includes('/')).sort(), ['SKILL.md', ...manifest.components.map((c) => `${c}.tsx`)]);
  const parts = files.filter((f) => f.includes('/'));
  assert.ok(parts.includes('chapter-card/stage.tsx'));
  assert.deepEqual(
    parts.filter((f) => !manifest.components.includes(f.split('/')[0]!)),
    [],
  );
  // the name is what a composition imports, so it has a scope
  assert.throws(() => packSource(CALLOUTS, { ...meta, name: 'callouts' }), /@scope\/name/);
  // a folder with no components is no package
  assert.throws(() => packSource(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-source-')), meta), /no components/);
});

test('a source package that lists a component it does not hold is refused', () => {
  const { manifest } = packSource(CALLOUTS, meta);
  const files = { 'arrow-note.tsx': fs.readFileSync(path.join(CALLOUTS, 'arrow-note.tsx')) };
  const hashes = { 'arrow-note.tsx': sha(files['arrow-note.tsx']) };
  const lying = { ...manifest, components: ['arrow-note', 'step-flow'], files: hashes, hash: contentHash(hashes) };
  const zip = zipSync({
    'moga-package.json': new TextEncoder().encode(JSON.stringify(lying)),
    'source/arrow-note.tsx': new Uint8Array(files['arrow-note.tsx']),
  });
  assert.throws(() => readAny(zip), /step-flow\.tsx/);
});

test('importing writes packages/<name>/, records it under its name, and keeps changes made here unless replace', () => {
  const p = new Project(tmpProject());
  const { bytes, manifest } = packSource(CALLOUTS, meta);
  const r = importSource(p, bytes);
  assert.equal(r.folder, 'packages/@moga/callouts');
  assert.ok(fs.existsSync(path.join(p.dir, 'packages/@moga/callouts/arrow-note.tsx')));
  assert.deepEqual(sourceRecords(p)['@moga/callouts'], { name: '@moga/callouts', version: '2.0.0', hash: manifest.hash });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8')).packages['@moga/callouts'].hash, manifest.hash);
  // a component package's records (by tag) never see it
  assert.ok(!('@moga/callouts' in records(p)));
  assert.equal(importSource(p, bytes).already, true);
  // changed here: the project's from then on
  fs.appendFileSync(path.join(p.dir, 'packages/@moga/callouts/arrow-note.tsx'), '\n');
  assert.deepEqual(
    sourceStatus(p).map((s) => [s.name, s.modified, s.missing]),
    [['@moga/callouts', true, false]],
  );
  assert.throws(() => importSource(p, bytes), /changed here/);
  const again = importSource(p, packSource(CALLOUTS, { ...meta, version: '2.0.1' }).bytes, { replace: true });
  assert.deepEqual(again.replaced, { version: '2.0.0', modified: true });
  assert.equal(sourceStatus(p)[0]!.modified, false);
});

test('import_package brings a source package in whole; as and items are for bundles', async () => {
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(tmpProject());
  const data = Buffer.from(packSource(CALLOUTS, meta).bytes).toString('base64');
  await assert.rejects(registry.run('import_package', { data, as: 'notes' }, ctx), /comes whole/);
  const r = (await registry.run('import_package', { data }, ctx)) as {
    folder: string;
    components: string[];
  };
  assert.equal(r.folder, 'packages/@moga/callouts');
  assert.equal(r.components.length, 5);
});

test('an official pack with a port ships as a source package of the port, its generator left out', async () => {
  const project = tmpProject();
  const file = await sourcePackage(PACKS['industrial-ui']!, path.join(import.meta.dirname, '../engine/library/industrial-ui'), '2.0.0', false, [project]);
  const { manifest, files } = readAny(new Uint8Array(fs.readFileSync(file)));
  assert.equal(manifest.name, '@moga/industrial-ui');
  assert.ok(files['fonts.css'], 'its faces come with it');
  assert.ok(!Object.keys(files).some((f) => f.startsWith('generate/')));
  assert.ok(fs.existsSync(path.join(project, 'packages/@moga/industrial-ui/fonts.css')));
});

test('a source package written in format 1.0 comes in written in the format of today: a clock group in it gives its time to what it held', async () => {
  await import('../ops/tsx-parse.ts');
  const old = `export default (
  <Composition id="blink" width={100} height={100} duration={2}>
    <Group id="dot@time" start={1} duration={1}>
      <Ellipse id="dot" w={[{ at: 1, value: 10 }, { at: 2, value: 40 }]} h={10} fill="#fff" />
    </Group>
  </Composition>
);
`;
  const files = { 'blink.tsx': new TextEncoder().encode(old) };
  const hashes = { 'blink.tsx': sha(files['blink.tsx']) };
  const manifest = {
    ...packSource(CALLOUTS, meta).manifest,
    name: '@me/blink',
    engine: '1.0',
    components: ['blink'],
    files: hashes,
    hash: contentHash(hashes),
  };
  const zip = zipSync({ 'moga-package.json': new TextEncoder().encode(JSON.stringify(manifest)), 'source/blink.tsx': files['blink.tsx'] });
  const p = new Project(tmpProject());
  importSource(p, zip);
  const text = fs.readFileSync(path.join(p.dir, 'packages/@me/blink/blink.tsx'), 'utf8');
  assert.match(text, /<Ellipse id="dot" duration=\{1\} fill="#fff" h=\{10\} start=\{1\} w=\{\[\{at: 1, value: 10\}, \{at: 2, value: 40\}\]\} \/>/);
  assert.doesNotMatch(text, /@time/);
});

const FOLDED = { name: '@me/cards', version: '1.0.0', title: 'Cards', description: 'Cards that move.' };
/** A component whose group is written as format 2.0 has it: placed and faded, which a folder of today is not. */
const folded = (fill: string) => `export default function Card() {
  return (
    <Group id="card" start={1} x={40} opacity={0.5}>
      <Rect id="plate" start={1} w={[{ at: 1, value: 10 }, { at: 2, value: 40 }]} h={10} fill="${fill}" />
      <Rect id="line" y={12} w={10} h={2} fill="#fff" />
    </Group>
  );
}
`;
const PLAIN = `export default function Dot() {
  return <Rect id="dot" w={4} h={4} fill="#0f0" />;
}
`;
/** A package's files as one of format 2.0 was packed. */
function oldPackage(files: Record<string, string>, version = '1.0.0') {
  const bytes = Object.fromEntries(Object.entries(files).map(([f, text]) => [f, new TextEncoder().encode(text)]));
  const hashes = Object.fromEntries(Object.entries(bytes).map(([f, b]) => [f, sha(b)]));
  const components = Object.keys(files).map((f) => f.slice(0, -'.tsx'.length));
  const manifest = { ...packSource(CALLOUTS, meta).manifest, ...FOLDED, version, engine: '2.0', components, files: hashes, hash: contentHash(hashes) };
  return zipSync({
    'moga-package.json': new TextEncoder().encode(JSON.stringify(manifest)),
    ...Object.fromEntries(Object.entries(bytes).map(([f, b]) => [`source/${f}`, b])),
  });
}
const cardFile = (dir: string, file = 'card.tsx') => path.join(dir, 'packages/@me/cards', file);

/** A project of format 2.0 that places the package's card, with the package in it as it was published. */
function oldProject(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-old-package-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  const record = {
    name: FOLDED.name,
    version: FOLDED.version,
    hash: contentHash(Object.fromEntries(Object.entries(files).map(([f, t]) => [f, sha(Buffer.from(t))]))),
  };
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'old', format: '2.0', packages: { [FOLDED.name]: record } }));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(cardFile(dir, f)), { recursive: true });
    fs.writeFileSync(cardFile(dir, f), text);
  }
  fs.writeFileSync(
    path.join(dir, 'compositions/film.tsx'),
    `import Card from '@me/cards/card.tsx';

export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Card id="one" />
  </Composition>
);
`,
  );
  return dir;
}

test('a package written in an earlier format is not one changed here once it is in, and an update of it needs no replace', () => {
  const p = new Project(tmpProject());
  const bytes = oldPackage({ 'card.tsx': folded('#111') });
  importSource(p, bytes);
  assert.notEqual(fs.readFileSync(cardFile(p.dir), 'utf8'), folded('#111'), 'it came in written in today’s format');
  assert.equal(sourceStatus(p)[0]!.modified, false);
  assert.equal(importSource(p, bytes).already, true);
  assert.deepEqual(importSource(p, oldPackage({ 'card.tsx': folded('#222') }, '1.1.0')).replaced, { version: '1.0.0', modified: false });
  fs.appendFileSync(cardFile(p.dir), '\n');
  assert.equal(sourceStatus(p)[0]!.modified, true);
  assert.throws(() => importSource(p, bytes), /changed here/);
});

test('converting a project leaves its packages as they were published, its older versions drawn and gone back to with them', async () => {
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const { sourceFiles } = await import('../ops/engine-preview.ts');
  const { versionFolder, versionSource } = await import('../ops/engine-history.ts');
  const { tsxBoxesAt } = await import('../ops/tsx-compile.ts');
  const dir = oldProject({ 'card.tsx': folded('#abcdef'), 'dot.tsx': PLAIN });
  const ctx = createContext(dir);
  const p = ctx.project;
  const older = ((await registry.run('snapshot', { name: 'older' }, ctx)) as { id: string }).id;
  await registry.run('convert_project', {}, ctx);
  const card = fs.readFileSync(cardFile(dir), 'utf8');
  assert.notEqual(card, folded('#abcdef'));
  assert.equal(sourceStatus(p)[0]!.modified, false);

  // drawn as the project now is, which is as it was then: the package is not converted once more
  const rel = 'compositions/film.tsx';
  const old = sourceFiles(path.join(dir, rel), { root: dir, read: versionSource(p, older) });
  const now = sourceFiles(path.join(dir, rel));
  assert.ok(Object.values(now.files).includes(card));
  const tsx = (files: Record<string, string>) => Object.entries(files).filter(([f]) => f.endsWith('.tsx'));
  assert.deepEqual(tsx(old.files), tsx(now.files));
  const folder = versionFolder(p, older, rel, path.join(dir, 'out/older'));
  const times = [0.5, 1.5, 2.5, 3.5];
  const drawn = await tsxBoxesAt(dir, rel, times);
  assert.ok('frames' in drawn && new Set(drawn.frames.map((f) => JSON.stringify(f))).size > 1, 'it moves');
  assert.deepEqual(await tsxBoxesAt(folder, rel, times), drawn);

  await registry.run('restore', { commit: older }, ctx);
  assert.equal(sourceStatus(p)[0]!.modified, false);
  assert.equal(fs.readFileSync(cardFile(dir), 'utf8'), card);

  // changed by hand, it is no version's any more
  fs.appendFileSync(cardFile(dir), '\n');
  assert.equal(sourceStatus(p)[0]!.modified, true);
  assert.throws(() => sourceFiles(path.join(dir, rel), { root: dir, read: versionSource(p, older) }), /package version not found/);
});

schedules(
  'whatever is done to a package, it reads as changed here when a person changed it and never when only MOGA did',
  async (_, random) => {
    const { registry } = await import('../ops/registry.ts');
    const { createContext } = await import('../ops/context.ts');
    const pick = <T>(of: T[]) => of[Math.floor(random() * of.length)]!;
    const files = () => ({ 'card.tsx': random() < 0.6 ? folded(pick(['#111', '#222'])) : PLAIN, ...(random() < 0.5 ? { 'dot.tsx': PLAIN } : {}) });
    const dir = oldProject(files());
    const ctx = createContext(dir);
    const said: string[] = [];
    let changed = false;
    const versions: string[] = [];
    const steps: Record<string, () => Promise<void>> = {
      edit: async () => {
        fs.appendFileSync(cardFile(dir), '// mine\n');
        changed = true;
      },
      snapshot: async () => void versions.push(((await registry.run('snapshot', { name: `v${versions.length}` }, ctx)) as { id: string }).id),
      convert: async () => void (await registry.run('convert_project', {}, ctx)),
      import: async () => {
        // the project is converted when it is opened, before anything else is done to it
        await steps.convert!();
        const bytes = oldPackage(files(), pick(['1.0.0', '1.1.0']));
        if (changed) assert.throws(() => importSource(ctx.project, bytes), /changed here/);
        importSource(ctx.project, bytes, { replace: changed });
        changed = false;
        versions.length = 0;
      },
      restore: async () => {
        if (!versions.length) return;
        await steps.convert!();
        await registry.run('restore', { commit: pick(versions) }, ctx);
      },
    };
    for (let i = 0; i < 12; i++) {
      const step = pick(Object.keys(steps));
      said.push(step);
      await steps[step]!();
      assert.equal(sourceStatus(ctx.project)[0]!.modified, changed, said.join(', '));
    }
  },
  8,
);
