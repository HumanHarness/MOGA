// The JSON → TSX converter on the command line: engine/convert-core.ts (which has no Node in it, issue #1373) over
// this computer's files. It reads the project and MOGA's own files, writes what the converter hands back under --out,
// draws each part that must be baked with `moga still`, and writes convert.json (what the engine does not draw yet,
// element by element).
//
//   node engine/convert.ts <project> <composition> [--out dir] [--theme light] [--tune '{"<element>":{"<prop>":value}}']
//   [--live-components]
//   (--tune: values the Studio tuned and has not written, drawn in place of the element's own at every time, as the
//   stage's runtime/props.ts propsOf draws them; --live-components: a project's own components drawn live by the
//   outside renderer rather than baked)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { moduleCode } from '../ops/components.ts';
import { Project } from '../ops/project.ts';
import { convertComposition, type ConvertHost } from './convert-core.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, theme: { type: 'string' }, tune: { type: 'string' }, 'live-components': { type: 'boolean' } },
});
const [dir, composition] = positionals;
if (!dir || !composition) throw new Error('usage: node engine/convert.ts <project> <composition> [--out dir]');
/** a path as the converter takes it: forward slashes, on Windows too */
const fwd = (p: string) => p.split(path.sep).join('/');
const project = new Project(dir);
const out = path.resolve(values.out ?? path.join('engine/fixture/projects', path.basename(path.resolve(dir))));
// MOGA's own folder: the checkout (this file is engine/convert.ts) or the package (bundled as dist/convert.js by
// scripts/npm-package.ts and scripts/engine-build.ts, beside dist/moga.js, with engine/library, tokens and runtime)
const repo = path.resolve(import.meta.dirname, '..');
/** MOGA's CLI as this copy has it: its source in a checkout, the bundle in a package */
const CLI = fs.existsSync(path.join(repo, 'cli', 'moga.ts')) ? path.join(repo, 'cli', 'moga.ts') : path.join(repo, 'dist', 'moga.js');

/** runtime/component-host.ts bundled for a page (its component.js loaded beside it). */
let hostJs: string | undefined;
const host: ConvertHost = {
  read(file) {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    return st?.isFile() ? new Uint8Array(fs.readFileSync(file)) : null;
  },
  list(folder) {
    const st = fs.statSync(folder, { throwIfNoEntry: false });
    return st?.isDirectory() ? fs.readdirSync(folder, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() })) : null;
  },
  moduleCode: (tag) => moduleCode(path.resolve(dir), tag),
  hostJs() {
    if (hostJs) return hostJs;
    const es = createRequire(import.meta.url)('esbuild') as typeof import('esbuild');
    const r = es.buildSync({ entryPoints: [path.join(repo, 'runtime/component-host.ts')], bundle: true, format: 'esm', platform: 'browser', write: false });
    return (hostJs = r.outputFiles[0]!.text);
  },
  importModule: (file) => import(pathToFileURL(file).href),
};

const t0 = performance.now();
const r = await convertComposition({
  compiled: project.compiled({ composition }),
  composition,
  dir: fwd(dir),
  out: fwd(out),
  repo: fwd(repo),
  cwd: fwd(process.cwd()),
  from: fwd(path.relative(process.cwd(), path.resolve(dir))),
  config: project.config as Record<string, unknown>,
  host,
  ...(values.theme ? { theme: values.theme } : {}),
  ...(values.tune ? { tune: JSON.parse(values.tune) as Record<string, Record<string, unknown>> } : {}),
  live: !!values['live-components'],
  groups: !!process.env.MOGA_CONVERT_GROUPS,
});
fs.mkdirSync(out, { recursive: true });
for (const [f, data] of r.files) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, data);
}
for (const b of r.bakes) bakeFrames(b.composition, b.into, b.frames);
const byWhy = new Map<string, number>();
for (const m of r.missing) byWhy.set(m.why, (byWhy.get(m.why) ?? 0) + 1);
fs.writeFileSync(path.join(out, 'convert.json'), JSON.stringify({ composition, theme: r.theme, missing: r.missing }, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      out: path.relative(process.cwd(), out),
      files: r.written.length,
      ms: Math.round(performance.now() - t0),
      kb: Math.round(r.written.reduce((s, n) => s + fs.statSync(path.join(out, `${n}.tsx`)).size, 0) / 1024),
      missing: Object.fromEntries([...byWhy].sort((a, b) => b[1] - a[1])),
    },
    null,
    2,
  ),
);

/** Draws a bake composition's frames on the stage, in a project of its own beside this one, into `into`. */
function bakeFrames(bake: object, into: string, frames: number) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-'));
  try {
    for (const e of fs.readdirSync(dir!)) if (e !== 'compositions' && e !== 'out') fs.symlinkSync(path.resolve(dir!, e), path.join(tmp, e));
    fs.mkdirSync(path.join(tmp, 'compositions'));
    fs.writeFileSync(path.join(tmp, 'compositions', 'bake.json'), JSON.stringify(bake));
    fs.mkdirSync(into, { recursive: true });
    for (let a = 0; a < frames; a += 500) {
      const ns = Array.from({ length: Math.min(500, frames - a) }, (_, i) => `${a + i}f`);
      execFileSync(process.execPath, [CLI, 'still', 'bake', JSON.stringify(ns)], {
        cwd: tmp,
        stdio: ['ignore', 'ignore', 'inherit'],
        maxBuffer: 1 << 28,
      });
    }
    for (let n = 0; n < frames; n++) {
      const f = `f${String(n).padStart(5, '0')}.png`;
      fs.renameSync(path.join(tmp, 'out/stills/bake', f), path.join(into, f));
    }
    fs.writeFileSync(path.join(into, 'done'), '');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
