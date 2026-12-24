// scripts/setup-nsh.ts runs from the post-checkout hook, where Git sets GIT_DIR (in a linked worktree): its own git
// commands must not reach the MOGA repository through it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { leaveRepository } from '../scripts/setup-nsh.ts';

const git = (cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env }).trim();

test("setup-nsh's git leaves the repository whose hook ran it alone", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-nsh-'));
  try {
    const repo = path.join(tmp, 'repo');
    const clean = { ...process.env };
    leaveRepository(clean);
    execFileSync('git', ['init', '--quiet', repo], { env: clean });
    git(repo, clean, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '--allow-empty', '-m', 'a');
    git(repo, clean, 'worktree', 'add', '--quiet', path.join(tmp, 'worktree'));
    // what post-checkout is given in a linked worktree
    const hook = { ...clean, GIT_DIR: path.join(repo, '.git', 'worktrees', 'worktree') };

    const leaked = path.join(tmp, 'leaked');
    fs.mkdirSync(leaked);
    git(leaked, hook, 'init', '--quiet');
    assert.equal(git(repo, clean, 'config', 'core.bare'), 'true', 'without it, git init rewrites the repository the hook ran in');
    git(repo, clean, 'config', 'core.bare', 'false');

    const env = { ...hook };
    leaveRepository(env);
    assert.equal(env.GIT_DIR, undefined);
    const nsh = path.join(tmp, 'nsh');
    fs.mkdirSync(nsh);
    git(nsh, env, 'init', '--quiet');
    assert.equal(git(repo, clean, 'config', 'core.bare'), 'false');
    assert.ok(fs.existsSync(path.join(nsh, '.git')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Ubuntu Actions installs missing web tools from signed Ubuntu archives only', { skip: process.platform !== 'linux' }, (t) => {
  if (!fs.existsSync('/etc/os-release') || !/^ID="?ubuntu"?$/m.test(fs.readFileSync('/etc/os-release', 'utf8'))) return t.skip('Ubuntu only');
  execFileSync('sh', ['test/nsh-llvm.sh'], { cwd: path.resolve(import.meta.dirname, '..') });
});
