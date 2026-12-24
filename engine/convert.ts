// The JSON → TSX converter on the command line: engine/convert-core.ts (which has no Node in it, issue #1373) over
// this computer's files. It reads the project and MOGA's own files, writes what the converter hands back under --out,
// draws each part that must be baked with `moga still`, and writes convert.json (what the engine does not draw yet,
// element by element).
//
//   node engine/convert.ts <project> <composition> [--out dir] [--theme light] [--tune '{"<element>":{"<prop>":value}}']
//   [--live-components] [--files <folder>]
//   (--tune: values the Studio tuned and has not written, drawn in place of the element's own at every time, as the
//   stage's runtime/props.ts propsOf draws them; --live-components: a project's own components drawn live by the
//   outside renderer rather than baked; --files: where the clips and pictures it names are, when not in <project>)
import { previewDocument } from '../core/preview-document.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Project } from '../ops/project.ts';
import { convertComposition, convertible } from './convert-core.ts';
import { printTree } from '../core/tsx-tree.ts';
import { upgrade } from '../core/tsx-upgrade.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { nodeHost } from './convert-host.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, theme: { type: 'string' }, tune: { type: 'string' }, 'live-components': { type: 'boolean' }, files: { type: 'string' } },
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

const host = nodeHost(dir, repo);

const tune = values.tune ? JSON.parse(values.tune) : undefined;
const { doc, tokens } = previewDocument(project.stageDoc(composition), project.tokensFor(composition), tune);
const t0 = performance.now();
/** the groups as the converter works them out, before the format's later steps */
const groups = !!process.env.MOGA_CONVERT_GROUPS;
const r = await convertComposition({
  compiled: convertible(doc, tokens),
  composition,
  dir: fwd(dir),
  out: fwd(out),
  repo: fwd(repo),
  cwd: fwd(process.cwd()),
  from: fwd(path.relative(process.cwd(), path.resolve(dir))),
  host,
  ...(values.theme ? { theme: values.theme } : {}),
  tune,
  live: !!values['live-components'],
  ...(values.files ? { files: fwd(path.resolve(values.files)) } : {}),
  groups,
});
fs.mkdirSync(out, { recursive: true });
// the converter writes groups that place, fade and mask (format 2.0): today's leaves them folders
const isFile = (f: string) => f.endsWith('.tsx') && path.dirname(f) === fwd(out);
const read = groups ? [] : [...r.files].filter(([f]) => isFile(f)).map(([f, data]) => ({ path: f, tree: parseTsx(String(data)) }));
for (const f of upgrade(read, '2.0').files) r.files.set(f.path, printTree(f.tree));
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
        // the bake is in JSON, which is drawn only where asked for (ops/chromium.ts)
        env: { ...process.env, MOGA_JSON_STAGE: '1' },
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
