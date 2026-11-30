// Render tests: need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { REPO, tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const probe = (f: string) => {
  const [w, h, n] = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=width,height,nb_read_frames',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, f),
  ])
    .toString()
    .trim()
    .split(',');
  return { w: +w, h: +h, frames: +n };
};
after(() => ctx.renderer.close());

test('render rules catch low contrast; the token fixes it', async () => {
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '#C9822B' } });
  const r = await run('lint', { composition: 'teaser' });
  assert.ok(r.issues.some((x: any) => x.rule === 'token/raw-color'));
  assert.ok(r.issues.some((x: any) => x.rule === 'a11y/contrast'));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '{md.sys.color.on-surface}' } });
  assert.equal((await run('lint', { composition: 'teaser' })).issues.length, 0);
});

test('still renders PNGs headlessly for compositions and assets', async () => {
  const s = await run('still', { composition: 'teaser', t: [4.4] });
  assert.match(s[0].file, /\.png$/);
  const a = await run('still', { asset: 'botCard', t: [1.5], theme: 'dark' });
  assert.match(a[0].file, /dark\.png$/);
});

test('MCP returns rendered frames as images', async () => {
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', tmpProject()],
      env: process.env as Record<string, string>,
    }),
  );
  try {
    const still = await client.callTool({ name: 'still', arguments: { asset: 'ctaButton', t: [1] } });
    const content = still.content as { type: string; text?: string }[];
    assert.equal(content[1]?.type, 'image', content[0].text);
  } finally {
    await client.close();
  }
});

test('preview renders one scene small and fast, with a strip of frames', async () => {
  const p = await run('preview', { composition: 'teaser', scene: 'team' });
  assert.deepEqual([p.fromFrame, p.toFrame, p.frames], [80, 160, 80]);
  assert.deepEqual(probe(p.video), { w: 960, h: 540, frames: 80 });
  assert.match(p.file, /strip\.png$/);
});

test('render of a range is frame-exact and full size', async () => {
  const r = await run('render', { composition: 'teaser', from: '4b', to: '100f' });
  assert.deepEqual(probe(r.out), { w: 1920, h: 1080, frames: 20 });
});

test('stills name frames, and seconds, frames and beats hit the same frame', async () => {
  const s = await run('still', { composition: 'teaser', t: [2.667, '80f', '4b'] });
  assert.deepEqual(
    s.map((x: any) => x.frame),
    [80, 80, 80],
  );
  assert.match(s[0].file, /f00080\.png$/);
});

test('the frame cache: a second preview renders nothing; editing one scene re-renders only its frames', async () => {
  const first = await run('preview', { composition: 'teaser', strip: 0 });
  assert.ok(first.rendered > 0);
  const again = await run('preview', { composition: 'teaser', strip: 0 });
  assert.equal(again.rendered, 0);
  assert.equal(again.cached, again.frames);
  await run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'url', props: { text: 'tobs.ai' } });
  const edited = await run('preview', { composition: 'teaser', strip: 0 });
  const endcard = await run('preview', { composition: 'teaser', scene: 'endcard', strip: 0, video: false });
  assert.ok(edited.rendered > 0, 'the edited scene re-renders');
  assert.ok(edited.rendered <= endcard.frames + 15, `only endcard frames (and its transition) re-render, got ${edited.rendered}`);
  assert.equal((await run('preview', { composition: 'teaser', scene: 'intro', strip: 0 })).rendered, 0);
});

test('a background render reports progress and cancels cleanly: no pages or encoders left behind', async () => {
  const live = { ...ctx, surface: 'mcp' as const };
  fs.rmSync(ctx.renderer.cacheDir(), { recursive: true, force: true });
  const job: any = await registry.run('render', { composition: 'teaser', background: true }, live);
  assert.equal(job.status, 'running');
  const seen: number[] = [];
  ctx.renderer.on('job', (j) => j.id === job.id && seen.push(j.done));
  while (!seen.some((d) => d >= 10)) await new Promise((r) => setTimeout(r, 50));
  const done: any = await registry.run('cancel', { job: job.id }, live);
  assert.equal(done.status, 'cancelled');
  const browser = await ctx.renderer.browser();
  assert.equal(browser.contexts().length, 0, 'every stage page closed');
  const ffmpeg = execFileSync('sh', ['-c', 'pgrep -x ffmpeg || true']).toString().trim();
  assert.equal(ffmpeg, '', 'no encoder left running');
  const list: any = await registry.run('jobs', {}, live);
  assert.equal(list.find((j: any) => j.id === job.id).status, 'cancelled');
});

test('a background preview finishes and its result is on the job', async () => {
  const live = { ...ctx, surface: 'http' as const };
  const job: any = await registry.run('preview', { composition: 'teaser', scene: 'intro', background: true }, live);
  const done: any = await registry.run('jobs', { job: job.id, wait: true }, live);
  assert.equal(done.status, 'done');
  assert.equal(done.result.frames, 80);
});

test('lang "all" renders one video per language, the scene only', async () => {
  const rs = await run('render', { composition: 'teaser', scene: 'action', lang: 'all', workers: 2 });
  assert.deepEqual(
    rs.map((r: any) => [r.lang, r.out]),
    [
      ['zh', 'out/teaser-zh-f160-240.mp4'],
      ['en', 'out/teaser-en-f160-240.mp4'],
    ],
  );
  for (const r of rs) assert.equal(probe(r.out).frames, 80);
  await assert.rejects(run('render', { composition: 'teaser', lang: 'all', out: 'x.mp4' }), /one file/);
});
