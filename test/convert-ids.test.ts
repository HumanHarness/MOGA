// What the converter writes parses: no two siblings share an id. A scene with a ground and no camera had it written
// twice, once by its parent and once fixed by itself (examples/industrial-ui pv, examples/transitions).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseTsx } from '../ops/tsx-parse.ts';

const REPO = path.join(import.meta.dirname, '..');

for (const [example, composition] of [
  ['industrial-ui', 'pv'],
  ['transitions', 'showcase'],
] as const)
  test(`${example} ${composition} converts to TSX that parses: a scene's ground is written once`, (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-convert-ids-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const dir = path.join(tmp, example);
    fs.cpSync(path.join(REPO, 'examples', example), dir, { recursive: true });
    const out = path.join(dir, 'out', composition);
    execFileSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), dir, composition, '--out', out, '--live-components'], { cwd: REPO, stdio: 'pipe' });
    for (const f of fs.readdirSync(out).filter((f) => f.endsWith('.tsx'))) assert.doesNotThrow(() => parseTsx(fs.readFileSync(path.join(out, f), 'utf8')), f);
  });
