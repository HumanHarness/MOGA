// A Hub package opened as a project of its own (the market's "Open in MOGA Studio": app.trymoga.app/?open=<blob>):
// imported as hub_import would, a composition per component framed as its live preview, and the Hub's builds kept
// beside each component under the key the web version looks them up by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const { createContext } = await import('../ops/context.ts');
const { registry } = await import('../ops/registry.ts');
const { BUILT, contentKey, contentKeyOf } = await import('../ops/components.ts');
const { REPO } = await import('../ops/project.ts');

test('contentKeyOf, from files in memory, is contentKey of the same folder on disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-key-'));
  const files: Record<string, string> = {
    'component.tsx': 'a',
    'schema.json': '{}',
    'a/b.ts': 'b',
    'a.ts': 'c',
    'a/z/y.ts': 'd',
    'ab/c.ts': 'e',
    '.build/x.js': 'ignored',
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  const mem = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  assert.equal(contentKeyOf(mem), contentKey(dir));
});

test('a bundle opens as a project: imported, a composition per component, its builds kept', async () => {
  // the transitions pack, packed as the Hub has it
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pack-'));
  fs.cpSync(path.join(REPO, 'examples/transitions'), src, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const packer = createContext(src);
  const packed = (await registry.run(
    'pack_folder',
    { folder: 'transitions', version: '1.0.0', name: '@t/transitions', title: 'Transitions', preview: false },
    packer,
  )) as {
    file: string;
  };
  const bytes = fs.readFileSync(path.resolve(src, packed.file));
  const tags = fs.readdirSync(path.join(src, 'components')).sort();
  const builds = Object.fromEntries(tags.map((t) => [t, `export default class extends HTMLElement { renderAt() {} } // ${t}`]));
  const url = 'https://hub.trymoga.app/v1/blobs/sha256-' + '1'.repeat(64);
  const p = (await registry.run('open_pack', { data: bytes.toString('base64'), url, builds }, packer)) as { id: string; dir: string; name: string };
  assert.equal(p.name, 'Transitions');
  assert.ok(p.dir.startsWith(path.join(process.env.MOGA_HOME!, 'projects')));
  const m = JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8'));
  assert.equal(m.bundles['@t/transitions'].url, url, 'recorded as hub_import records it');
  assert.deepEqual(
    fs.readdirSync(path.join(p.dir, 'compositions')).sort(),
    tags.map((t) => `${t}.json`),
  );
  const doc = JSON.parse(fs.readFileSync(path.join(p.dir, 'compositions', 'whip-blur.json'), 'utf8'));
  assert.deepEqual([doc.meta.width, doc.meta.height], [1920, 1080]);
  assert.deepEqual(
    doc.elements.map((e: { id: string }) => e.id),
    ['shot-a', 'shot-b', 'whip-blur'],
    'framed as its live preview: over two shots that cut',
  );
  for (const t of tags) {
    const dir = path.join(p.dir, 'components', t);
    assert.equal(fs.readFileSync(path.join(dir, BUILT, `${contentKey(dir)}.js`), 'utf8'), builds[t], `${t}: its build is kept under its key`);
  }
  // the project opens and lints: its compositions are valid
  const ctx = createContext(p.dir);
  try {
    const lint = (await registry.run('lint', { composition: 'wipe-panels' }, ctx)) as { errors: number };
    assert.equal(lint.errors, 0);
  } finally {
    await ctx.renderer.close();
    await packer.renderer.close();
  }
  // a second time is a second project
  const again = (await registry.run('open_pack', { data: bytes.toString('base64') }, packer)) as { name: string; dir: string };
  assert.equal(path.basename(again.dir), 'Transitions-2');
});
