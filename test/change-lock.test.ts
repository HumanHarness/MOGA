// A change reads the project under the same lock its writes take. Files are written in place (history.exclusive
// serialises the writers across processes), so a change that read a composition while another process, holding the
// lock, was half way through writing it saw half a file and failed: two assignments of an orchestrator editing one
// composition at once (orchestrate.test.ts) did, now and then. Here the other process is played by a lock held in
// this one, with the file half written, so the moment is not left to timing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { jsonProject, tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('a change waits for a write under way in another process, and never reads its half-written file', async () => {
  const dir = jsonProject();
  // an agent's turn: a change it makes reads the composition as it was first (to remind it of what the person decided)
  const ctx = { ...createContext(dir), surface: 'mcp' as const, by: { chat: 'c1', message: 'm1' } };
  const file = path.join(dir, 'compositions', 'teaser.json');
  const whole = fs.readFileSync(file, 'utf8');
  let finish!: () => void;
  const writing = new Promise<void>((ok) => (finish = ok));
  // the other process: it holds the project's lock and has written half of the composition so far
  const other = history.exclusiveDir(dir, async () => {
    fs.writeFileSync(file, whole.slice(0, Math.floor(whole.length / 2)));
    await writing;
    fs.writeFileSync(file, whole);
  });
  while (!fs.existsSync(path.join(dir, 'history', 'lock'))) await pause(5);
  let settled = false;
  const edit = registry.run('edit_elements', { composition: 'teaser', elements: [{ element: 'cta', props: { y: 600 } }] }, ctx).finally(() => (settled = true));
  await pause(150);
  // it waits for the lock instead of reading (and failing on) the half-written file
  assert.equal(settled, false);
  finish();
  await other;
  await edit;
  const doc = await registry.run('get_composition', { name: 'teaser', element: 'cta' }, ctx);
  assert.match(JSON.stringify(doc), /"y":600/);
});

test("an agent's edit over MCP waits for a write under way in another process: its answer's before-read is under the lock too", async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const { REPO } = await import('./helpers.ts');
  const dir = tmpProject();
  const ctx = createContext(dir, { opened: true });
  // in TSX, as the serve that has a chat's project open leaves it
  await registry.run('info', {}, ctx);
  const file = path.join(dir, 'compositions', 'teaser.tsx');
  const whole = fs.readFileSync(file, 'utf8');
  const chat = ctx.chats.create('api', 'teaser');
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir, '--by', chat.id + ':m1'],
      env: process.env as Record<string, string>,
    }),
  );
  try {
    // the other process (another assignment's MCP server): it holds the lock and has written half of the composition
    fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'history', 'lock'));
    fs.writeFileSync(file, whole.slice(0, Math.floor(whole.length / 2)));
    const edit = client.callTool({ name: 'note', arguments: { composition: 'teaser', t: 1, text: 'red' } });
    await pause(300);
    // it finishes writing and lets go; the edit, which read nothing meanwhile, goes on
    fs.writeFileSync(file, whole);
    fs.rmSync(path.join(dir, 'history', 'lock'), { recursive: true, force: true });
    const r = (await edit) as { isError?: boolean; content: { text: string }[] };
    assert.equal(r.isError, undefined, r.content[0]?.text);
    assert.equal(fs.readFileSync(file, 'utf8'), whole);
  } finally {
    await client.close();
    await ctx.renderer.close();
  }
});

test("a stalled holder that is still running keeps the project's lock; a dead one's is broken; a release never removes another's", async () => {
  const { spawn } = await import('node:child_process');
  const dir = jsonProject();
  const lock = path.join(dir, 'history', 'lock');
  const was = { ...history.lockTiming };
  Object.assign(history.lockTiming, { beatMs: 20, staleMs: 100, hardMs: 600 });
  const hold = (pid: number) => {
    fs.mkdirSync(lock, { recursive: true });
    fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid, token: 'theirs' }));
    // its last beat a little past staleMs ago
    const old = new Date(Date.now() - 200);
    fs.utimesSync(lock, old, old);
  };
  const alive = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
  try {
    // another process whose beat stopped (a long synchronous step) but that still runs: waited for until hardMs
    hold(alive.pid!);
    let taken = false;
    const t0 = Date.now();
    const waiting = history.exclusiveDir(dir, () => void (taken = true));
    await pause(300);
    assert.equal(taken, false, 'not taken from a running process before hardMs');
    await waiting;
    assert.ok(Date.now() - t0 >= 350, 'taken once hardMs passed since its last beat');

    // a process that ended holding it: broken after staleMs
    const dead = spawn(process.execPath, ['-e', '']);
    await new Promise((ok) => dead.on('exit', ok));
    hold(dead.pid!);
    const t1 = Date.now();
    await history.exclusiveDir(dir, () => {});
    assert.ok(Date.now() - t1 < 400, 'a dead holder is not waited for until hardMs');

    // while a change ran, its lock was taken as left behind and is someone else's now: its release leaves that one
    await history.exclusiveDir(dir, () => {
      fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid: alive.pid, token: 'next' }));
    });
    assert.equal(JSON.parse(fs.readFileSync(path.join(lock, 'owner'), 'utf8')).token, 'next');
  } finally {
    alive.kill();
    Object.assign(history.lockTiming, was);
  }
});
