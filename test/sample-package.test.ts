// The official samples (@moga/sample, @moga/sample-en: scripts/sample-package.ts) as a person gets them: each packed
// as the script packs it, opened from the package in a fresh MOGA home, and every component it carries loads, builds
// and is known to every layer that names it. A sample that would open with loading indicators or shapes missing fails
// here. No network, no browser (the package is packed without its covers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lintDoc } from '../core/lint.ts';
import { createContext } from '../ops/context.ts';
import { readProjectComponents } from '../ops/components.ts';
import { REPO } from '../ops/project.ts';
import { listProjects } from '../ops/projects.ts';
import { registry } from '../ops/registry.ts';
import { jsonProject, tmpProject } from './helpers.ts';
import { SAMPLES, sampleProblems } from '../scripts/sample-package.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

for (const s of SAMPLES)
  test(`${s.name}, packed and opened in a fresh home, loads every component it draws`, async () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sample-'));
    fs.cpSync(path.join(REPO, s.dir), copy, { recursive: true, filter: (f) => !f.includes(`${path.sep}out`) && !f.includes(`${path.sep}golden`) });
    const packed = (await registry.run(
      'pack_project_package',
      { whole_project: true, version: '1.0.0', name: s.name, title: s.title, composition: s.composition, preview: false },
      createContext(copy),
    )) as { file: string };
    const opened = (await registry.run('open_pack', { path: packed.file }, createContext(copy))) as { id: string; dir: string };
    const ctx = createContext(opened.dir);

    const shipped = fs.readdirSync(path.join(REPO, s.dir, 'components')).sort();
    assert.deepEqual(
      readProjectComponents(opened.dir).components.map((c) => c.tag),
      shipped,
      'the opened copy has every component the sample has',
    );
    assert.deepEqual(await sampleProblems(ctx), []);
    // a fresh copy holds each component package as it was packed: nothing reads as changed here
    assert.deepEqual(
      ((await registry.run('list_packages', {}, ctx)) as { tag: string; modified: boolean }[]).filter((p) => p.modified).map((p) => p.tag),
      [],
    );
    // the Studio reopens a copy only when it came from the sample's package (studio/features/sample.ts)
    assert.equal(listProjects().find((p) => p.id === opened.id)?.from?.package, s.name);
    // and the window on it knows it is the sample (info), so the tour runs there and not in an older copy
    assert.equal(((await registry.run('info', {}, ctx)) as { from?: { package: string } }).from?.package, s.name);
  });

test('a sample whose component packages are gone is refused', async () => {
  const copy = tmpProject('sample');
  assert.deepEqual(await sampleProblems(createContext(copy)), []);
  fs.rmSync(path.join(copy, 'packages'), { recursive: true });
  assert.notDeepEqual(await sampleProblems(createContext(copy)), []);
});

test('a sample from before MOGA stopped shipping M3 Expressive has no components, and says so', async () => {
  const copy = jsonProject('sample');
  fs.rmSync(path.join(copy, 'components'), { recursive: true });
  const problems = await sampleProblems(createContext(copy));
  // MOGA made it, from no package: the Studio does not take it for the sample (studio/features/sample.ts)
  assert.equal(((await registry.run('info', {}, createContext(copy))) as { from?: unknown }).from, undefined);
  const logo = problems.find((p) => p.startsWith('el-logo-charge mark:'));
  assert.ok(logo, problems.slice(0, 3).join('\n'));
  assert.match(logo, /component\/unknown <m3e-loading-indicator>/);
  // lint says why and how to bring it back (its rules alone: no browser, as in CI)
  const old = createContext(copy);
  const issues = lintDoc(old.project.compiled({ composition: 'el-logo-charge' }), { components: old.project.components() });
  const fix = issues.find((i) => i.rule === 'component/unknown')?.fix ?? '';
  assert.match(fix, /MOGA shipped; it ships none now/);
  // the way back first: the package on MOGA Hub (scripts/m3e-packages.ts --publish), named as the Hub names it
  assert.match(fix, /hub_import @m3e\/loading-indicator\b/);
});
