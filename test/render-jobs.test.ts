// Renders as jobs, on the engine: background renders, MCP calls that outlast a client's patience, one writer per file,
// a video per language, and a composition held against footage. Needs moga-gpu and ffmpeg.
import { after } from 'node:test';
import { test as slow } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { asJob } from '../ops/registry/render.ts';
import { createContext } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { filmProject } from './helpers.ts';

const ctx = createContext(filmProject());
const mcp = { ...ctx, surface: 'mcp' as const };
type Input = Record<string, unknown>;
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Input, as: typeof ctx = ctx): Promise<any> => registry.run(name, input, as);
const engine = { skip: !fs.existsSync(engineBinary()) && 'moga-gpu is not built' };
const test = (name: string, body: () => Promise<void>) => slow(name, engine, body);
const draft = { composition: 'teaser', scale: 0.25, quality: 'draft' };
const frames = (f: string) =>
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

test('a background render reports progress and cancels cleanly: no engine and no half file left behind', async () => {
  const seen: number[] = [];
  const job = await run('render', { composition: 'teaser', out: 'out/stopped.mp4', background: true }, mcp);
  assert.equal(job.status, 'running');
  ctx.renderer.on('job', (j) => j.id === job.id && seen.push(j.done));
  while (!seen.some((d) => d > 0)) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await run('cancel', { job: job.id }, mcp)).status, 'cancelled');
  assert.equal((await run('jobs', {}, mcp)).find((j: any) => j.id === job.id).status, 'cancelled');
  const left = fs.readdirSync(path.join(ctx.project.dir, 'out')).filter((f) => f.includes('stopped'));
  assert.deepEqual(left, []);
  if (process.platform !== 'win32') {
    const engines = execFileSync('sh', ['-c', `pgrep -P ${process.pid} -x moga-gpu || true`]).toString();
    assert.equal(engines, '', 'no engine left drawing');
  }
});

test('over MCP a render returns before the client gives up, and a second render of its file gets the same job', async () => {
  // a short render answers as any call does
  assert.equal((await run('render', { ...draft, to: 0.2, out: 'out/short.mp4' }, mcp)).out, 'out/short.mp4');
  // one that outlasts the wait comes back as its job, with how to follow it
  const long = await run('render', { composition: 'teaser', out: 'out/final.mp4', background: true }, mcp);
  const handed: any = await asJob(mcp, long, 1);
  assert.deepEqual([handed.id, handed.status], [long.id, 'running']);
  assert.match(handed.note, /jobs \{ job: "render-\d+", wait: true \}/);
  // the agent's retry is handed the render already writing the file; other settings for that file are refused
  const again = await run('render', { composition: 'teaser', out: 'out/final.mp4', background: true }, mcp);
  assert.equal(again.id, long.id);
  assert.match(again.note, /already rendering out\/final\.mp4/);
  await assert.rejects(run('render', { ...draft, out: 'out/final.mp4', background: true }, mcp), new RegExp(`out/final\\.mp4 is being written by ${long.id}`));
  // cancel takes id as well as job, and the file is free again
  assert.equal((await run('cancel', { id: long.id }, mcp)).status, 'cancelled');
  assert.equal((await run('render', { ...draft, to: 0.2, out: 'out/final.mp4' }, mcp)).out, 'out/final.mp4');
});

test('two renders side by side both finish, each with every frame', async () => {
  const jobs = await Promise.all(['a', 'b'].map((n) => run('render', { ...draft, to: 1, out: `out/${n}.mp4`, background: true }, mcp)));
  const done = await Promise.all(jobs.map((j) => run('jobs', { job: j.id, wait: true }, mcp)));
  assert.deepEqual(
    done.map((j) => [j.status, j.result.out, frames(j.result.out)]),
    [
      ['done', 'out/a.mp4', 30],
      ['done', 'out/b.mp4', 30],
    ],
  );
});

test('a render says what its file holds, and lang "all" writes one video per language', async () => {
  const r = await run('render', { ...draft, from: 2, to: '65f' });
  assert.deepEqual([r.check.playable, r.check.codec, r.check.frames, r.check.fps], [true, 'h264', 5, 30]);
  await run('put_strings', { lang: 'en', strings: { 帮我改这个: 'Change this for me' } });
  const rs = await run('render', { ...draft, element: 'action', to: '165f', lang: 'all' });
  assert.deepEqual(
    rs.map((x: any) => [x.lang, frames(x.out)]),
    [
      ['zh', 5],
      ['en', 5],
    ],
  );
  await assert.rejects(run('render', { ...draft, lang: 'all', out: 'x.mp4' }), /one file/);
});

test('compare: a film matches a render of itself, is called late against one further on, and takes a mark as its stretch', async () => {
  const r = await run('render', { composition: 'teaser', from: 0, to: 1.5, quality: 'draft', out: 'media/opening.mp4' });
  const late = await run('compare', { composition: 'teaser', reference: r.out, t: 0, ref_t: 0.2, dur: 1.2 });
  assert.equal(late.lag, 6);
  assert.ok(late.findings.includes('the candidate is 6 frames (200 ms) late'), JSON.stringify(late.findings));
  // a mark on the footage names the stretch and the circled part: compare takes it instead of times and fractions
  const mark = await run('mark_example', {
    verdict: 'good',
    scope: 'reference',
    reference: 'media/opening.mp4',
    from: 0.2,
    to: 1.2,
    region: { x: 480, y: 270, w: 960, h: 540 },
    note: 'this entrance is worth copying',
    still: false,
  });
  const same = await run('compare', { composition: 'teaser', example: mark.id });
  assert.deepEqual([same.ref_t, same.dur, same.region, same.lag, same.findings], [0.2, 1, [0.25, 0.25, 0.5, 0.5], 0, []]);
});
