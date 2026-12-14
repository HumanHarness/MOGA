// The converter's monkey walks (issue #1360, docs/decisions/tsx-format.md#versions): random sequences of the real
// operations in test/monkey/catalogue.ts, run through the registry on the monkey's project, and after each one the
// film converted to TSX (engine/convert.ts) and held to the converter's invariants. The space check
// (test/convert-space.test.ts) draws documents from the format's dimensions; a walk reaches the documents editing
// makes, which nobody thinks to draw: elements renamed, pasted, grouped, timed and keyed in turn.
//
// After every step:
// - the conversion runs to its end, and every file it writes compiles in the engine (ops/tsx-compile.ts);
// - every element of the film is either in what it wrote or reported in convert.json's missing, by id;
// - the same project files give the same bytes (so undo and redo give back the conversion of what they restore).
// The first step that breaks one is the shortest walk that fails: its trail is printed. Longer walks by hand:
// CONVERT_MONKEY_STEPS=200 CONVERT_MONKEY_SEEDS=4,5 node --test test/convert-monkey.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compileTsx } from '../ops/tsx-compile.ts';
import { ROOT } from './monkey/catalogue.ts';
import { monkeyProject, random } from './monkey/project.ts';

const STEPS = Number(process.env.CONVERT_MONKEY_STEPS ?? 30);
const SEEDS = (process.env.CONVERT_MONKEY_SEEDS ?? '3').split(',').map(Number);
const CONVERT = path.join(import.meta.dirname, '../engine/convert.ts');

/** The film converted into a fresh compositions/ folder of `dir` (the engine's compiler reads a composition only from
 * one): its files' text by name, and the ids it reported missing. */
function converted(project: string, dir: string) {
  const out = path.join(dir, 'compositions');
  fs.rmSync(out, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [CONVERT, project, ROOT, '--out', out, '--live-components'], { encoding: 'utf8' });
  if (r.status !== 0) return { error: (r.stderr || r.stdout).trim().split('\n').slice(-4).join('\n') };
  const files = Object.fromEntries(
    (fs.readdirSync(out, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .sort()
      .map((f) => [f.split(path.sep).join('/'), fs.readFileSync(path.join(out, f), 'utf8')]),
  );
  const missing = (JSON.parse(fs.readFileSync(path.join(out, 'convert.json'), 'utf8')) as { missing: { id: string }[] }).missing.map((m) => m.id);
  return { files, missing };
}

for (const seed of SEEDS)
  test(`convert monkey ${seed}: after each of ${STEPS} random operations the film converts, compiles, keeps every element and is the same for the same files`, async () => {
    const p = await monkeyProject({
      'clip.mp4': Buffer.from('video one'),
      'clip2.mp4': Buffer.from('video two'),
      'pic.png': Buffer.from('picture one'),
      'pic2.png': Buffer.from('picture two'),
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-monkey-'));
    const trail: string[] = [];
    const seen = new Map<string, string>();
    try {
      const r = random(seed);
      for (let i = 0; i <= STEPS; i++) {
        trail.push(i === 0 ? 'the project as made' : (await p.step(r, i)).label);
        const at = () => {
          // the project and what it converted to, kept by hand: CONVERT_MONKEY_OUT=/tmp/walk
          if (process.env.CONVERT_MONKEY_OUT) fs.cpSync(p.dir, process.env.CONVERT_MONKEY_OUT, { recursive: true });
          return `${trail.at(-1)}\nthe walk:\n  ${trail.join('\n  ')}`;
        };
        const c = converted(p.dir, dir);
        assert.ok(!('error' in c), `the converter failed after ${at()}\n${'error' in c ? c.error : ''}`);
        if ('error' in c) return;
        for (const f of Object.keys(c.files)) {
          const errors = (await compileTsx(dir, `compositions/${f}`)).diagnostics.filter((d) => d.severity === 'error');
          assert.deepEqual(
            errors.map((e) => e.message),
            [],
            `${f} does not compile after ${at()}`,
          );
        }
        // every element of the film's scenes, by id: written (as itself or as the groups named after it) or reported
        const text = Object.values(c.files).join('\n');
        const ids = new Set([...text.matchAll(/\bid=\{?"([^"]+)"/g)].map((m) => m[1]!.split('@')[0]!));
        const compiled = p.ctx.project.compiled({ composition: ROOT });
        const lost = compiled.groups
          .flatMap((g) => g.layers.map((l) => l.id))
          .filter((id) => !ids.has(id) && !c.missing.includes(id))
          .sort();
        assert.deepEqual(lost, [], `elements neither written nor reported after ${at()}`);
        const files = p.files();
        const bytes = JSON.stringify(c.files);
        const before = seen.get(files);
        if (before !== undefined) assert.equal(bytes, before, `the same files converted otherwise after ${at()}`);
        seen.set(files, bytes);
      }
    } finally {
      p.remove();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
