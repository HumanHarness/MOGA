// The converter as a package carries it (issue #1384): engine/convert.ts bundled as dist/convert.js beside dist/moga.js
// (scripts/npm-package.ts, scripts/engine-build.ts), in a folder with none of the checkout's sources, still turns a JSON
// composition into TSX; and MOGA finds it there (ops/engine-render.ts converter()).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { jsonProject } from './helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the bundled converter converts a JSON composition in a package with no engine sources', async (t) => {
  const pkg = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pkg-'));
  const dir = jsonProject('launch');
  t.after(() => {
    fs.rmSync(pkg, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // the package's layout: what scripts/npm-package.ts ships, read from the checkout through links
  for (const f of ['runtime', 'core', 'tokens', 'styles', 'node_modules']) fs.symlinkSync(path.join(ROOT, f), path.join(pkg, f));
  fs.mkdirSync(path.join(pkg, 'engine'));
  fs.symlinkSync(path.join(ROOT, 'engine', 'library'), path.join(pkg, 'engine', 'library'));
  // the converter reads what it wrote, to write it in today's format
  fs.mkdirSync(path.join(pkg, 'engine', 'format'));
  fs.symlinkSync(path.join(ROOT, 'engine', 'format', 'dist'), path.join(pkg, 'engine', 'format', 'dist'));
  fs.mkdirSync(path.join(pkg, 'examples'));
  fs.symlinkSync(path.join(ROOT, 'examples', 'launch'), path.join(pkg, 'examples', 'launch'));
  await build({
    entryPoints: [path.join(ROOT, 'engine/convert.ts')],
    outfile: path.join(pkg, 'dist/convert.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node26',
    packages: 'external',
    logLevel: 'error',
  });
  assert.ok(!fs.existsSync(path.join(pkg, 'engine', 'convert.ts')) && !fs.existsSync(path.join(pkg, 'cli')));
  const out = path.join(dir, 'out', 'conv');
  const r = spawnSync(process.execPath, [path.join(pkg, 'dist/convert.js'), dir, 'showcase', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, 'showcase.tsx')), 'the TSX written');
  const report = JSON.parse(fs.readFileSync(path.join(out, 'convert.json'), 'utf8')) as { missing: unknown[] };
  assert.ok(Array.isArray(report.missing));
});

test('MOGA finds the converter: the source in a checkout', async () => {
  const { converter } = await import('../ops/engine-render.ts');
  assert.equal(converter(), path.join(ROOT, 'engine', 'convert.ts'));
});
