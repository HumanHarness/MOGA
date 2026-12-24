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
  assert.deepEqual(
    files.filter((f) => !f.includes('/')).sort(),
    manifest.components.map((c) => `${c}.tsx`),
  );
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
