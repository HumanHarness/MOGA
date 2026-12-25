// Render jobs: background renders, MCP calls that outlast a client's patience, and two renders at once. Needs
// Chromium and ffmpeg, so it runs in local `pnpm check` (test:render), not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject());
const probe = (f: string) =>
  +execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=nb_read_frames',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, f),
  ])
    .toString()
    .trim();
after(() => ctx.renderer.close());

test('a background render reports progress and cancels cleanly: no pages or encoders left behind', async () => {
  const live = { ...ctx, surface: 'mcp' as const };
  // the clips earlier tests keep with feedback render in the background on stage pages of their own: let them finish
  const { clipsSettled } = await import('../ops/registry.ts');
  await clipsSettled();
  fs.rmSync(ctx.renderer.cacheDir(), { recursive: true, force: true });
  const job: any = await registry.run('render', { composition: 'teaser', background: true }, live);
  assert.equal(job.status, 'running');
  const seen: number[] = [];
  ctx.renderer.on('job', (j) => j.id === job.id && seen.push(j.done));
  while (!seen.some((d) => d >= 10)) await new Promise((r) => setTimeout(r, 50));
  const done: any = await registry.run('cancel', { job: job.id }, live);
  assert.equal(done.status, 'cancelled');
  const browser = await ctx.renderer.browser();
  // the render's pages show its pin (teaser@<n>); pages kept warm for the next still or lint may stay
  const open = browser.contexts().flatMap((c) => c.pages().map((p) => decodeURIComponent(p.url())));
  assert.deepEqual(
    open.filter((u) => u.includes('@')),
    [],
    'every stage page of the render closed',
  );
  // only this process's encoders: the other render test files run alongside and start ffmpeg of their own
  const ffmpeg = execFileSync('sh', ['-c', `pgrep -P ${process.pid} -x ffmpeg || true`])
    .toString()
    .trim();
  assert.equal(ffmpeg, '', 'no encoder left running');
  const list: any = await registry.run('jobs', {}, live);
  assert.equal(list.find((j: any) => j.id === job.id).status, 'cancelled');
});

test('a background preview finishes and its result is on the job', async () => {
  const live = { ...ctx, surface: 'http' as const };
  const job: any = await registry.run('preview', { composition: 'teaser', element: 'intro', background: true }, live);
  const done: any = await registry.run('jobs', { job: job.id, wait: true }, live);
  assert.equal(done.status, 'done');
  assert.equal(done.result.frames, 80);
});

test('two renders of the same frames at once both finish: frames the other one painted are handed on', async () => {
  const live = { ...ctx, surface: 'http' as const };
  fs.rmSync(ctx.renderer.cacheDir(), { recursive: true, force: true });
  // both look at an empty cache, then paint the same frames side by side: before, the one that found a frame the
  // other had just painted never gave it to its encoder, and stayed "running" at done = total for ever
  const a: any = await registry.run('render', { composition: 'teaser', to: 2, out: 'out/a.mp4', background: true }, live);
  const b: any = await registry.run('render', { composition: 'teaser', to: 2, out: 'out/b.mp4', background: true }, live);
  const [ja, jb]: any[] = await Promise.all([registry.run('jobs', { job: a.id, wait: true }, live), registry.run('jobs', { job: b.id, wait: true }, live)]);
  assert.deepEqual([ja.status, jb.status], ['done', 'done']);
  assert.equal(ja.result.out, 'out/a.mp4');
  assert.equal(probe('out/a.mp4'), probe('out/b.mp4'));
  assert.deepEqual(
    fs.readdirSync(path.join(ctx.project.dir, 'out')).filter((f) => f.includes('.partial')),
    [],
    'no partial file left',
  );
});

test('over MCP a render returns before the client gives up, and a second render of its file gets the same job', async () => {
  const live = { ...ctx, surface: 'mcp' as const };
  fs.rmSync(ctx.renderer.cacheDir(), { recursive: true, force: true });
  const { MCP_WAIT_MS } = await import('../ops/registry/render.ts');
  assert.ok(MCP_WAIT_MS < 60_000, 'inside Claude Code’s 60 s');
  // a short render answers as it always did
  const short: any = await registry.run('render', { composition: 'teaser', to: 0.5, out: 'out/short.mp4' }, live);
  assert.equal(short.out, 'out/short.mp4');
  // a long one (here: the wait made tiny) comes back as a running job, with how to follow it
  const { asJob } = await import('../ops/registry/render.ts');
  const long: any = await registry.run('render', { composition: 'teaser', out: 'out/long.mp4', background: true }, live);
  const handed: any = await asJob(live, long, 1);
  assert.deepEqual([handed.id, handed.status], [long.id, 'running']);
  assert.match(handed.note, /jobs \{ job: "render-\d+", wait: true \}/);
  await registry.run('cancel', { job: long.id }, live);
  // the agent's retry with background: true is handed the render already writing the file
  const first: any = await registry.run('render', { composition: 'teaser', out: 'out/final.mp4', background: true }, live);
  const again: any = await registry.run('render', { composition: 'teaser', out: 'out/final.mp4', background: true }, live);
  assert.equal(again.id, first.id);
  assert.match(again.note, /already rendering out\/final\.mp4/);
  // other settings for the same file are refused while it is written
  await assert.rejects(
    registry.run('render', { composition: 'teaser', out: 'out/final.mp4', quality: 'draft', background: true }, live),
    new RegExp(`out/final\\.mp4 is being written by ${first.id}`),
  );
  // cancel takes id as well as job
  assert.equal(((await registry.run('cancel', { id: first.id }, live)) as any).status, 'cancelled');
  // and the file is free again
  const next: any = await registry.run('render', { composition: 'teaser', to: 0.5, out: 'out/final.mp4' }, live);
  assert.equal(next.out, 'out/final.mp4');
});
