// The converter runs without Node (issue #1373): engine/convert-core.ts bundles for the browser with no Node built-in
// in it, and that bundle, given the project's files through an in-memory host, writes byte for byte what the CLI
// (engine/convert.ts) writes. So the web version, which bundles the same module, converts a project as the desktop does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { Project } from '../ops/project.ts';
import { printTree } from '../core/tsx-tree.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { jsonProject } from './helpers.ts';
import type { ConvertHost, convertComposition as Convert } from '../engine/convert-core.ts';

const REPO = path.join(import.meta.dirname, '..');
const fwd = (p: string) => p.split(path.sep).join('/');

test('the converter bundles for the browser and writes what the CLI writes', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-core-'));
  try {
    const es = createRequire(import.meta.url)('esbuild') as typeof import('esbuild');
    // platform browser: a Node built-in anywhere in its imports fails the build. The TSX reader's Wasm is loaded as the
    // web version loads it, by the file web/vite.config.ts puts in place of Node's
    const webLoad = path.join(REPO, 'web/src/node/format-load.ts');
    const built = await es.build({
      stdin: {
        contents: `export { convertComposition } from './engine/convert-core.ts';\nexport { loadFormat } from './web/src/node/format-load.ts';`,
        resolveDir: REPO,
      },
      plugins: [{ name: 'web', setup: (b) => b.onResolve({ filter: /^\.\/format-load\.ts$/ }, () => ({ path: webLoad })) }],
      bundle: true,
      platform: 'browser',
      format: 'esm',
      write: false,
      logLevel: 'silent',
    });
    const bundle = path.join(tmp, 'convert-core.mjs');
    fs.writeFileSync(bundle, built.outputFiles[0]!.text);
    const { convertComposition, loadFormat } = (await import(pathToFileURL(bundle).href)) as {
      convertComposition: typeof Convert;
      loadFormat: () => Promise<void>;
    };
    await loadFormat();

    // a film with nested compositions, and one with code elements (written as pages, issue #1358)
    for (const [dir, composition] of [
      [path.join(REPO, 'examples/sample'), 'moga-promo'],
      [jsonProject('code'), 'code'],
    ] as const) {
      const cli = path.join(tmp, composition);
      const r = spawnSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), dir, composition, '--out', cli, '--live-components'], {
        cwd: REPO,
        encoding: 'utf8',
      });
      assert.equal(r.status, 0, r.stderr);

      // every file the converter may read, held in memory as a web version holds a project
      const disk = new Map<string, Uint8Array>();
      const folders = new Map<string, { name: string; dir: boolean }[]>();
      const load = (d: string) => {
        const es_ = fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.name !== 'node_modules' && e.name !== '.git' && e.name !== 'out');
        folders.set(
          fwd(d),
          es_.map((e) => ({ name: e.name, dir: e.isDirectory() })),
        );
        for (const e of es_) {
          const f = path.join(d, e.name);
          if (e.isDirectory()) load(f);
          else if (e.isFile()) disk.set(fwd(f), new Uint8Array(fs.readFileSync(f)));
        }
      };
      for (const d of [dir, path.join(REPO, 'engine/library'), path.join(REPO, 'tokens'), path.join(REPO, 'examples')]) load(d);
      const asked: string[] = [];
      const host: ConvertHost = {
        read: (f) => (asked.push(f), disk.get(f) ?? null),
        list: (f) => folders.get(f) ?? null,
        moduleCode: () => assert.fail('a live component needs no module here'),
        hostJs: () => assert.fail('a live component needs no host script here'),
        importModule: (f) => import(pathToFileURL(f).href),
      };
      const project = new Project(dir);
      const out = await convertComposition({
        compiled: project.compiled({ composition }),
        composition,
        dir: fwd(dir),
        out: fwd(cli),
        repo: fwd(REPO),
        from: fwd(path.relative(REPO, dir)),
        host,
        live: true,
      });
      const tsx = [...out.files].filter(([f]) => f.endsWith('.tsx'));
      if (composition === 'moga-promo') assert.ok(tsx.length > 1, 'a film with nested compositions writes several files');
      else
        assert.ok(
          [...out.files.keys()].some((f) => /\/pages\/.+\/index\.html$/.test(f)),
          'a code element is written as a page',
        );
      // the CLI then leaves the groups folders, as convert_project does
      const read = [...out.files]
        .filter(([f]) => f.endsWith('.tsx') && path.dirname(f) === fwd(cli))
        .map(([f, data]) => ({ path: f, tree: parseTsx(String(data)) }));
      for (const f of upgrade(read, '2.0').files) out.files.set(f.path, printTree(f.tree));
      for (const [f, data] of out.files) assert.equal(String(data), fs.readFileSync(f, 'utf8'), `${path.relative(cli, f)} differs from the CLI's`);
      assert.deepEqual(out.missing, (JSON.parse(fs.readFileSync(path.join(cli, 'convert.json'), 'utf8')) as { missing: unknown[] }).missing);
      assert.ok(asked.length > 0);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
