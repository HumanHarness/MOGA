// CI checks a push against the last green commit of its branch (scripts/ci-base.ts), so no change lands unchecked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { greenBase } from '../scripts/ci-base.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const tmp = (t: { after: (f: () => void) => void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ci-base-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

test('whatever runs are cancelled or fail, a green run has checked every change since the green one before', async (t) => {
  // git gives a hook's own repository to what it runs
  for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
  const seed = Number(process.env.CI_BASE_SEED ?? 2623);
  const next = random(seed);
  const dir = tmp(t);
  const origin = path.join(dir, 'origin');
  git(dir, 'init', '-q', '-b', 'trunk', origin);
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  const push = (file: string, text: string) => {
    fs.writeFileSync(path.join(origin, file), text);
    git(origin, 'add', '.');
    git(origin, 'commit', '-q', '-m', file);
    return git(origin, 'rev-parse', 'HEAD');
  };
  const runs: { head_sha: string; green: boolean }[] = [{ head_sha: push('start', ''), green: true }];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const q = new URL(url).searchParams;
    assert.deepEqual([q.get('branch'), q.get('event'), q.get('status')], ['trunk', 'push', 'success']);
    return Response.json({ workflow_runs: runs.filter((r) => r.green).slice(-1) });
  });
  // the files no run that passed has looked at yet
  const unchecked = new Set<string>();
  let skipped = 0;
  for (let i = 0; i < 40; i++) {
    const file = `f${Math.floor(next() * 12)}`;
    const head_sha = push(file, String(i));
    unchecked.add(file);
    const end = next();
    if (end < 0.4) {
      runs.push({ head_sha, green: false }); // cancelled while it waited
      skipped++;
      continue;
    }
    const clone = path.join(dir, `clone-${i}`);
    git(dir, 'clone', '-q', '--depth=2', `file://${origin}`, clone);
    const base = await greenBase('test/repo', 'trunk', 'token', clone);
    const looked = git(clone, 'diff', '--name-only', base, 'HEAD').split('\n');
    for (const f of unchecked) assert.ok(looked.includes(f), `seed ${seed}, push ${i}: ${f} was left out`);
    const green = end > 0.6;
    if (green) unchecked.clear();
    else skipped++;
    runs.push({ head_sha, green });
    fs.rmSync(clone, { recursive: true, force: true });
  }
  assert.ok(skipped > 5);
});

test('without a green commit a push selects every check', (t) => {
  const { changes } = parse(fs.readFileSync(path.join(REPO, '.github/workflows/ci.yml'), 'utf8')).jobs;
  const { run } = changes.steps.find((s: { id?: string }) => s.id === 'paths');
  const dir = tmp(t);
  // stands for GitHub, which does not answer
  const down = path.join(dir, 'down.cjs');
  fs.writeFileSync(down, "globalThis.fetch = async () => new Response('', { status: 503 });");
  const out = path.join(dir, 'out');
  fs.writeFileSync(out, '');
  const github = { GITHUB_OUTPUT: out, GITHUB_REPOSITORY: 'test/repo', GITHUB_REF_NAME: 'trunk', GH_TOKEN: 'x', BASE: '' };
  const env = { ...process.env, NODE_OPTIONS: `--require ${down}`, ...github };
  const r = spawnSync('bash', ['-e', '-c', run], { cwd: REPO, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /GitHub returned 503/);
  for (const check of ['ci', 'engine', 'ui', 'cef', 'sync']) assert.match(fs.readFileSync(out, 'utf8'), new RegExp(`^${check}=true$`, 'm'));
});
