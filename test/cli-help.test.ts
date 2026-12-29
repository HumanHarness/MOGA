// Asking how a command works never runs it (#3085): `moga serve --help` once started the serve and converted a project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CLI = path.join(import.meta.dirname, '..', 'cli', 'moga.ts');

test("--help and -h print a command's help, and nothing is started or written", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-help-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, MOGA_HOME: path.join(home, 'moga') };
  const says = (...args: string[]) => {
    // a command that ran after all would stay up: it is ended, and the test fails
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: home, env, encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, `moga ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  for (const args of [
    ['serve', '--help'],
    ['serve', '-h'],
    ['--help', 'serve'],
    ['serve', '--port', '0', '--help'],
  ])
    assert.match(says(...args), /^moga serve\n[^]*--port/, args.join(' '));
  assert.match(says('mcp', '--help'), /^moga mcp\n/);
  assert.equal(says('new-project', '--help'), says('help', 'new-project'));
  assert.deepEqual(fs.readdirSync(home), [], 'nothing was written');
});
