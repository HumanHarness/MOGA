import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { programOnPath } from '../agent/on-path.ts';

const WINDOWS = process.platform === 'win32';

test('a program is found where the PATH first has one that runs', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-path-'));
  const was = process.env.PATH;
  t.after(() => {
    process.env.PATH = was;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const name = WINDOWS ? 'agent.exe' : 'agent';
  const put = (folder: string, file: string, mode: number) => {
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    fs.writeFileSync(path.join(root, folder, file), '', { mode });
  };
  fs.mkdirSync(path.join(root, 'a folder', name), { recursive: true });
  // a file by that name that does not run: npm's shell script beside the .cmd on Windows, no permission elsewhere
  put('not run', 'agent', 0o644);
  put('first', name, 0o755);
  put('second', name, 0o755);
  const all = ['missing', 'a folder', 'not run', 'first', 'second'];

  process.env.PATH = ['', ...all.map((f) => path.join(root, f))].join(path.delimiter);
  assert.equal(programOnPath('agent')?.toLowerCase(), path.join(root, 'first', name).toLowerCase());
  process.env.PATH = path.join(root, 'not run');
  assert.equal(programOnPath('agent'), undefined);
});
