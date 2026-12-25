#!/usr/bin/env node
// Builds the engine the Hub's Worker runs MOGA's operations with (engine/run.ts, docs/decisions/sync.md#remote-mcp) into
// hub/engine/dist/engine.mjs: the operations bundled as MOGA in the browser bundles them (web/vite.config.ts: node:fs is a
// file system in memory, render, chromium, ffmpeg and webp are the tab's), plus what a Worker needs apart:
//   - every operation's input validator compiled now (Ajv standalone), since a Worker may not compile code at run time
//   - the TSX format's Wasm as modules beside it, for the same reason
//   - the repo files the operations read (tokens, styles, skills), put in the memory file system when it loads
// wrangler runs it before it deploys or serves the Hub ("build" in hub/wrangler.jsonc).
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { Ajv } from 'ajv';
import standalone from 'ajv/dist/standalone/index.js';
import { ruleSchema } from '../../ops/tsx-rules.ts';
import { OPERATIONS } from '../../ops/registry.ts';

const repo = path.resolve(import.meta.dirname, '../..');
const out = path.join(repo, 'hub/engine/dist');
const web = path.join(repo, 'web/src');
fs.mkdirSync(out, { recursive: true });

// 1. validators: one module, each operation's under an id, found again by its schema (engine/ajv.ts)
const ajv = new Ajv({ allErrors: true, useDefaults: true, strict: false, code: { source: true, esm: true } });
const keys: Record<string, string> = {};
for (const [i, o] of [...OPERATIONS, { input: ruleSchema }].entries()) {
  const key = JSON.stringify(o.input);
  if (keys[key]) continue;
  keys[key] = `v${i}`;
  ajv.addSchema({ ...o.input, $id: `v${i}` });
}
const code = standalone.default(ajv, Object.fromEntries(Object.values(keys).map((k) => [k, k])));
fs.writeFileSync(path.join(out, 'validators.mjs'), `${code}\nexport const KEYS = ${JSON.stringify(keys)};\n`);

// 2. what the operations read from the repo, at the paths ops/project.ts looks (REPO is /repo in the bundle)
const files: Record<string, string> = {};
for (const top of ['tokens', 'styles', 'skills'])
  for (const f of fs.readdirSync(path.join(repo, top), { recursive: true, withFileTypes: true }))
    if (f.isFile()) {
      const abs = path.join(f.parentPath, f.name);
      files[`/repo/${path.relative(repo, abs).split(path.sep).join('/')}`] = fs.readFileSync(abs, 'utf8');
    }
fs.writeFileSync(path.join(out, 'repo-files.json'), JSON.stringify(files));

// 3. the bundle
const node = (f: string) => path.join(web, 'node', f);
const swap: Record<string, string> = {
  [path.join(repo, 'ops/render.ts')]: path.join(web, 'render.ts'),
  [path.join(repo, 'agent/engines.ts')]: path.join(web, 'engines.ts'),
  [path.join(repo, 'ops/chromium.ts')]: path.join(web, 'chromium.ts'),
  [path.join(repo, 'ops/ffmpeg.ts')]: path.join(web, 'ffmpeg.ts'),
  [path.join(repo, 'ops/webp.ts')]: path.join(web, 'webp.ts'),
  [path.join(repo, 'ops/format-load.ts')]: path.join(repo, 'hub/engine/format-load.ts'),
  [path.join(repo, 'ops/format-full.ts')]: path.join(repo, 'hub/engine/format-full.ts'),
};
const r = await build({
  entryPoints: [path.join(repo, 'hub/engine/entry.ts')],
  outfile: path.join(out, 'engine.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  conditions: ['workerd', 'worker', 'browser'],
  minify: true,
  logLevel: 'warning',
  metafile: true,
  // a CommonJS package's require of a Node module, which workerd answers with nodejs_compat
  banner: { js: "import { createRequire as __mogaRequire } from 'node:module'; const require = __mogaRequire('/');" },
  // Node's import.meta.dirname and url are undefined in a Worker: the repo's folder, as the memory file system has it
  define: { 'import.meta.dirname': '"/repo/ops"', 'import.meta.url': '"file:///repo/ops/engine.mjs"' },
  plugins: [
    {
      name: 'moga-engine',
      setup(b) {
        b.onResolve({ filter: /^(node:)?(fs|fs\/promises)$/ }, () => ({ path: node('fs.ts') }));
        b.onResolve({ filter: /^(node:)?(child_process|http|readline)$/ }, () => ({ path: node('unavailable.ts') }));
        b.onResolve({ filter: /^ajv$/ }, () => ({ path: path.join(repo, 'hub/engine/ajv.ts') }));
        b.onResolve({ filter: /^moga-engine:repo-files$/ }, () => ({ path: path.join(out, 'repo-files.json') }));
        b.onResolve({ filter: /^moga-engine:validators$/ }, () => ({ path: path.join(out, 'validators.mjs') }));
        // a Wasm module goes beside the bundle and stays an import, for Cloudflare to compile (format-load.ts)
        b.onResolve({ filter: /\.wasm$/ }, (a) => {
          const from = path.resolve(a.resolveDir, a.path);
          const name = `${path.relative(path.join(repo, 'engine'), from).split(path.sep).join('-')}`;
          fs.copyFileSync(from, path.join(out, name));
          return { path: `./${name}`, external: true };
        });
        b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' }));
        b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: fs.readFileSync(a.path, 'utf8'), loader: 'text' }));
        b.onResolve({ filter: /^\./ }, (a) => {
          const to = swap[path.resolve(a.resolveDir, a.path)];
          return to ? { path: to } : undefined;
        });
      },
    },
  ],
});
const bytes = Object.values(r.metafile.outputs).reduce((n, o) => n + o.bytes, 0);
const wasm = fs.readdirSync(out).filter((f) => f.endsWith('.wasm'));
const beside = wasm.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
console.log(
  `hub/engine/dist/engine.mjs: ${(bytes / 1e6).toFixed(1)} MB, ${OPERATIONS.length} operations; ${wasm.length} Wasm modules, ${(beside / 1e6).toFixed(1)} MB`,
);
