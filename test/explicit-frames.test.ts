// The explicit form draws the same frames (engine/explicit.ts, docs/decisions/nodes.md TB2b): every engine fixture, and
// every composition of every example converted by engine/convert.ts, drawn by the engine before and after its groups
// of shapes became layers, gives the same display list on every tenth frame, and lint finds nothing new. Needs the
// engine built, so not in the fast tests:
//   (cd engine && cargo build --release --bin moga-gpu)   then   node --test test/explicit-frames.test.ts
// MOGA_GPU names another build of moga-gpu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';
import { explicitLayers } from '../engine/explicit.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { jsonProject, tmpProject } from './helpers.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const bin = engineBinary();
const items = (file: string) => {
  const r = spawnSync(bin, ['--source', file, '--items', '--step', '10'], { encoding: 'utf8', maxBuffer: 1 << 30 });
  return { ok: r.status === 0, out: r.stdout };
};
const codes = (file: string) => {
  const r = spawnSync(bin, ['--source', file, '--check'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return ((JSON.parse(r.stdout || '{"diagnostics":[]}') as { diagnostics: { code: string }[] }).diagnostics ?? []).map((d) => d.code).sort();
};

/** Each .tsx of `dir` printed as its tree into `a`, and in the explicit form into `b`, beside `dir` (so its imports
 * still reach the library); answers how many layers were made. A file the tree cannot read is left out of both. */
function sides(dir: string): { a: string; b: string; made: number; files: string[] } {
  const a = `${dir}~a`,
    b = `${dir}~b`;
  let made = 0;
  const files: string[] = [];
  for (const d of [a, b]) {
    fs.rmSync(d, { recursive: true, force: true });
    fs.cpSync(dir, d, { recursive: true });
  }
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.tsx'))) {
    let t;
    try {
      t = parseTsx(fs.readFileSync(path.join(dir, f), 'utf8'));
    } catch {
      continue;
    }
    const ex = printTree(explicitLayers(t));
    made += (ex.match(/<Layer /g) ?? []).length - (printTree(t).match(/<Layer /g) ?? []).length;
    fs.writeFileSync(path.join(a, f), printTree(t));
    fs.writeFileSync(path.join(b, f), ex);
    files.push(f);
  }
  return { a, b, made, files };
}

function same(dir: string, only?: string): number {
  const { a, b, made, files } = sides(dir);
  try {
    for (const f of files) {
      if (only && f !== only) continue;
      const [x, y] = [items(path.join(a, f)), items(path.join(b, f))];
      assert.equal(y.ok, x.ok, `${dir}/${f}: compiles ${x.ok} before, ${y.ok} after`);
      // a file that does not compile prints its diagnostics, compared below
      if (x.ok) assert.ok(x.out === y.out, `${dir}/${f}: the frames differ`);
      assert.deepEqual(codes(path.join(b, f)), codes(path.join(a, f)), `${dir}/${f}: lint`);
    }
  } finally {
    fs.rmSync(a, { recursive: true, force: true });
    fs.rmSync(b, { recursive: true, force: true });
  }
  return made;
}

test('the engine fixtures draw the same frames in the explicit form', { skip: !fs.existsSync(bin) && `no ${bin}` }, () => {
  assert.ok(same(path.join(REPO, 'engine/fixture/source')) >= 3);
});

test('every example converted draws the same frames in the explicit form', { skip: !fs.existsSync(bin) && `no ${bin}` }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-explicit-'));
  let made = 0;
  try {
    const kept = fs.readdirSync(path.join(REPO, 'test/fixtures/json-projects'));
    for (const p of fs.readdirSync(path.join(REPO, 'examples'))) {
      if (!fs.existsSync(path.join(REPO, 'examples', p, 'compositions'))) continue;
      // a copy, as it was in JSON: opening a project may write it (a migration), and the examples stay as they are
      const project = kept.includes(p) ? jsonProject(p) : tmpProject(p);
      const dir = path.join(project, 'compositions');
      for (const c of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        const name = c.slice(0, -5),
          to = path.join(out, p, name);
        // converted as it was before this form, then compared with the form
        const r = spawnSync(process.execPath, ['engine/convert.ts', project, name, '--out', to], {
          cwd: REPO,
          encoding: 'utf8',
          env: { ...process.env, MOGA_CONVERT_GROUPS: '1' },
        });
        if (r.status !== 0) continue;
        made += same(to, `${name}.tsx`);
      }
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
  assert.ok(made >= 50, `${made} layers made`);
});
