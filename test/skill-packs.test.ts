// Issue #3261: a new project has no skill on how to make a film. Those are packages on the Marketplace, and one reads
// as the project's own once it is brought in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { skillsFor } from '../agent/skills.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { createContext } from '../ops/context.ts';
import { publish } from '../ops/hub.ts';
import { registry } from '../ops/registry.ts';
import { packSource } from '../ops/source-packages.ts';
import { SKILL_PACKS, skillMeta, writeSkill } from '../scripts/skill-packs.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const REPO = path.resolve(import.meta.dirname, '..');

const written = (name: string) => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-skill-')), name);
  writeSkill(name, dir);
  return dir;
};

test('no skill on making films comes with MOGA, and each on the Marketplace names only skills that are there', () => {
  const own = skillsFor(undefined, REPO).map((s) => s.name);
  for (const name of Object.keys(SKILL_PACKS)) {
    assert.ok(!own.includes(name), `${name} comes with MOGA`);
    const dir = written(name);
    const text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
    assert.doesNotMatch(text, /\]\((?!https?:)[^)]*\.md\)/, `${name} links to a page its package does not hold`);
    for (const [, other] of text.matchAll(/\(skill:([a-z-]+)\)/g)) assert.ok(other! in SKILL_PACKS || own.includes(other!), `${name} names ${other}`);
  }
});

test('a skill alone is a package: found on the Marketplace, brought in, and read with its own files', async () => {
  const { server, url } = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'local' });
  process.env.MOGA_HUB_URL = url;
  process.env.MOGA_HUB_TOKEN = 'local';
  try {
    for (const name of ['explainer', 'extract-taste', 'filming-software']) await publish(packSource(written(name), skillMeta(name)).bytes);
    const ctx = createContext(tmpProject());
    const run = (op: string, i: object) => registry.run(op, i, ctx) as Promise<any>;
    const found = await run('search', { kind: 'hub_package', q: 'explain how photosynthesis works' });
    assert.equal((found.items ?? found)[0].title, 'Make an explainer');
    assert.deepEqual((found.items ?? found)[0].contents, { skill: 1 });
    assert.equal((await run('hub_import', { name: '@moga/extract-taste' })).skill, 'extract-taste');
    const skill = skillsFor(ctx.project.dir, REPO).find((s) => s.name === 'extract-taste')!;
    assert.equal(skill.kind, 'guide');
    // {skill_dir} is where the package is, and the script it runs is there
    const script = /node (\S+measure\.mjs)/.exec(skill.body)![1]!;
    assert.ok(script.startsWith(ctx.project.dir) && fs.existsSync(script));
    // text under someone else's licence brings that licence
    const { folder } = await run('hub_import', { name: '@moga/filming-software' });
    assert.match(fs.readFileSync(path.join(ctx.project.dir, folder, 'LICENSE.txt'), 'utf8'), /MIT/);
  } finally {
    server.close();
  }
});
