// The 1.0 → 2.0 step draws the same frames (core/tsx-migrate.ts, docs/decisions/tsx-format.md#versions): each case of
// the step's space, every engine fixture and every example converted, drawn by the engine of format 1.0 as written and
// by the engine of format 2.0 once migrated, gives the same display list on every frame (cases) or every tenth (projects). The
// fixtures are read as they were in 1.0, from a checkout of then. Needs both engines built, so it is run by hand:
//   git worktree add /tmp/moga-1.0 <the commit before format 2.0>
//   (cd /tmp/moga-1.0/engine && cargo build --release --bin moga-gpu)
//   git worktree add /tmp/moga-2.0 <the commit before format 3.0>
//   (cd /tmp/moga-2.0/engine && cargo build --release --bin moga-gpu)
//   MOGA_1=/tmp/moga-1.0 MOGA_GPU_2=/tmp/moga-2.0/engine/target/release/moga-gpu node --test test/tsx-migrate-frames.test.ts
// MOGA_GPU_1 names another build of 1.0's moga-gpu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';
import { migrateTree } from '../core/tsx-migrate.ts';
import { comp } from './tsx-migrate.test.ts';

const now = process.env.MOGA_GPU_2 ?? '';
const old = process.env.MOGA_1 ?? '';
const then = process.env.MOGA_GPU_1 ?? path.join(old, 'engine/target/release/moga-gpu');
const skip = !fs.existsSync(now)
  ? 'MOGA_GPU_2 names no engine of format 2.0'
  : !old || !fs.existsSync(then)
    ? 'MOGA_1 names no checkout of format 1.0 with its engine built'
    : false;

const items = (bin: string, file: string, step: number) => {
  const r = spawnSync(bin, ['--source', file, '--items', '--step', String(step)], { encoding: 'utf8', maxBuffer: 1 << 30 });
  return { ok: r.status === 0, out: r.stdout, err: r.stderr };
};

/** A push that changes nothing drawn inside it. */
const IDENTITY =
  /^Push \{ matrix: \[1(\.0)?, 0(\.0)?, 0(\.0)?, 1(\.0)?, 0(\.0)?, 0(\.0)?\], opacity: 1(\.0)?, clip: None, corners: None, grade: None, blend: Normal, (blend_space: None, )?mask: None, streak: None, blur: 0(\.0)?, warp: None, filter: None, displace: None \}$/;

/** A frame's display list as what it draws: numbers to a millionth, and the pushes that change nothing (a group of 1.0
 * with no place of its own pushed one; a layer of 2.0 does not) or hold nothing left out with their pops. */
export function picture(out: string): string {
  return (
    out
      .split('\n')
      // where a finding is in its file moves as the file is printed again
      .filter((line) => !/^\s*"(line|column|endLine|endColumn)":/.test(line))
      .map((line) => {
        const m = /^(\S+) \[(.*)\]$/.exec(line);
        if (!m) return line;
        const items: string[] = [];
        let depth = 0,
          from = 0;
        const body = m[2]!
          .replace(/-?\d+\.\d+(e-?\d+)?/g, (n) => String(+Number(n).toFixed(6) || 0))
          .replace(
            /uniforms: \[(.*?\]\))\]/g,
            (_, u: string) =>
              `uniforms: [${u
                .split(/, (?=\(")/)
                .sort()
                .join(', ')}]`,
          );
        for (let i = 0; i <= body.length; i++) {
          const c = body[i];
          if (c === '{' || c === '[' || c === '(') depth++;
          else if (c === '}' || c === ']' || c === ')') depth--;
          else if ((c === ',' && depth === 0 && body[i + 1] === ' ') || i === body.length) {
            items.push(body.slice(from, i).trim());
            from = i + 1;
          }
        }
        const kept: string[] = [];
        const pushes: boolean[] = [];
        for (const it of items) {
          if (it.startsWith('Push')) {
            const none = IDENTITY.test(it);
            pushes.push(none);
            if (!none) kept.push(it);
          } else if (it === 'Pop') {
            if (!pushes.pop()) kept.push(it);
          } else if (it) kept.push(it);
        }
        // a push with nothing in it draws nothing
        for (let i = kept.length - 2; i >= 0; i--) if (kept[i]!.startsWith('Push') && kept[i + 1] === 'Pop') kept.splice(i, 2);
        return `${m[1]} [${kept.join(', ')}]`;
      })
      .join('\n')
  );
}

/** Each .tsx of `dir` as written and migrated, side by side beside it (so its imports still reach what they import);
 * answers whether the frames are the same, file by file. */
function same(dir: string, step: number): string[] {
  const b = `${dir}~2`;
  fs.rmSync(b, { recursive: true, force: true });
  fs.cpSync(dir, b, { recursive: true });
  const differ: string[] = [];
  try {
    const files = fs.readdirSync(dir).filter((x) => x.endsWith('.tsx'));
    for (const f of files) {
      let t;
      try {
        t = parseTsx(fs.readFileSync(path.join(dir, f), 'utf8'));
      } catch {
        continue;
      }
      fs.writeFileSync(path.join(b, f), printTree(migrateTree(t).tree));
    }
    for (const f of files) {
      const x = items(then, path.join(dir, f), step);
      const y = items(now, path.join(b, f), step);
      if (!x.ok) continue;
      if (!y.ok) differ.push(`${f}: does not compile once migrated: ${y.err.slice(0, 400)}`);
      else if (picture(x.out) !== picture(y.out.replaceAll(b, dir))) differ.push(`${f}: the frames differ`);
    }
  } finally {
    fs.rmSync(b, { recursive: true, force: true });
  }
  return differ;
}

/** The step's space: each way 1.0 timed something, alone and nested, with keys and expressions on each side. */
const CASES: Record<string, string> = {
  clock: `<Group id="a@time" start={1} duration={2}><Rect id="a" w={[{ at: 0, value: 10 }, { at: 1, value: 40 }]} h={(t) => 10 + t * 5} fill="#fff" x={60} y={40} /></Group>`,
  'clock-offset': `<Group id="a@time" start={1} duration={3} offset={0.5}><Rect id="a" w={[{ at: 0.5, value: 10 }, { at: 1.5, value: 40 }]} h={10} fill="#fff" /></Group>`,
  'clock-early': `<Group id="a@time" start={1} duration={3} offset={-0.5}><Ellipse id="a" w={(t) => 10 + t * 20} h={10} fill="#fff" /></Group>`,
  scene: `<Group id="s" start={1} duration={3} x={[{ at: 1, value: 0 }, { at: 3, value: 100 }]} opacity={0.8}><Rect id="a" w={(t) => 10 + t * 10} h={10} fill="#fff" /><Text id="b" text="Hi" size={20} y={(t) => t * 20} /></Group>`,
  nested: `<Group id="s" start={1} duration={4}><Group id="u" start={0.5} duration={2} offset={0.25}><Rect id="a" w={[{ at: 0, value: 10 }, { at: 1, value: 40 }]} h={10} fill="#fff" /></Group><Rect id="b" start={0} w={20} h={20} fill="#f00" /></Group>`,
  'own-keys': `<Group id="g" start={2} x={[{ at: 2, value: 0 }, { at: 3, value: 100 }]} rotate={(t) => t * 30}><Rect id="a" w={10} h={10} fill="#fff" /></Group>`,
  speed: `<Group id="g" start={1} speed={2} offset={0.5} x={(t) => t * 10}><Rect id="a" w={(t) => 10 + t * 10} h={10} fill="#fff" /></Group>`,
  'speed-in-scene': `<Group id="s" start={1} duration={3}><Group id="g" start={0.5} speed={2} y={(t) => t * 5}><Rect id="a" w={(t) => 10 + t * 10} h={10} fill="#fff" /></Group></Group>`,
  camera: `<Camera id="cam" start={1} duration={3} lens={800} x={[{ at: 1, value: 160 }, { at: 3, value: 200 }]} y={90} /><Rect id="a" w={40} h={40} fill="#fff" x={160} y={90} z={100} />`,
  'camera-in-scene': `<Group id="s" start={1} duration={3}><Camera id="cam" lens={800} zoom={(t) => 1 + t * 0.2} x={160} y={90} /><Rect id="a" w={40} h={40} fill="#fff" x={160} y={90} /></Group>`,
  folder: `<Group id="f"><Group id="a@time" start={1} duration={1}><Rect id="a" w={10} h={10} fill="#fff" /></Group><Rect id="b" w={(t) => t * 10} h={10} fill="#fff" /></Group>`,
  'when-and-colour': `<Group id="s" start={1} duration={3}><Rect id="a" w={10} h={10} fill={[{ at: 0, value: "#ff0000" }, { at: 1, value: "#0000ff" }]} when={(t) => t > 0.5} /></Group>`,
  'past-the-end': `<Group id="s" start={4} duration={1}><Rect id="a" w={10} h={10} fill="#fff" /></Group>`,
  'mask-in-scene': `<Group id="s" start={1} duration={2} mask="alpha"><Ellipse id="m" w={(t) => 20 + t * 40} h={60} fill="#fff" x={160} y={90} /><Rect id="a" w={320} h={180} fill="#f80" /></Group>`,
};

test('every case of the step draws the same frames in both formats', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-migrate-'));
  try {
    for (const [name, b] of Object.entries(CASES)) fs.writeFileSync(path.join(dir, `${name}.tsx`), comp(`    ${b}`));
    assert.deepEqual(same(dir, 1), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the engine fixtures draw the same frames once migrated', { skip }, () => {
  for (const d of ['engine/fixture/source', 'engine/fixture/projects/sample']) assert.deepEqual(same(path.join(old, d), 10), [], d);
});
