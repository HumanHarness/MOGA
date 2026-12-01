// Reference videos: marked by stretch and part of the frame, kept in the library, found again by an agent. Needs ffmpeg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createHandler } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

const video = (f: string, seconds = 3) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=320x180:rate=25:duration=${seconds}`, '-pix_fmt', 'yuv420p', f]);
  return f;
};
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
video(path.join(ctx.project.dir, 'media/ref.mp4'));
const linked = video(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-linked-')), 'elsewhere.mp4'), 2);

test('a stretch and a part of a reference are marked good, with who it is for', async () => {
  const [r] = await run('list_references', {});
  assert.deepEqual([r.path, r.width, r.height, r.fps, r.duration], ['media/ref.mp4', 320, 180, 25, 3]);
  const e = await run('mark_example', {
    scope: 'reference',
    reference: 'media/ref.mp4',
    from: 1,
    to: 2.2,
    region: { x: 20, y: 10, w: 100, h: 60 },
    verdict: 'good',
    note: '@agent 这里的色块切换节奏可以照着做',
  });
  assert.deepEqual(e.mentions, ['agent']);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, e.still)), 'the marked frame is kept, boxed');
  const again = await run('list_references', {});
  assert.deepEqual(again[0].good, [e.id]);
  assert.deepEqual(
    (await run('list_examples', { reference: 'media/ref.mp4' })).map((x: any) => [x.from, x.to, x.region.w]),
    [[1, 2.2, 100]],
  );
  const tl = await run('timeline', { reference: 'media/ref.mp4' });
  assert.equal(tl.tracks.length, 1);
  assert.equal(tl.examples[0].id, e.id);
  const f = await run('reference_frame', { example: e.id, crop: true });
  assert.equal(f.t, 1.6);
  const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(ctx.project.dir, f.file)])
    .toString()
    .trim()
    .split(',')
    .map(Number);
  assert.deepEqual([w, h], [100, 60]);
});

test('a mark outside the video is refused', async () => {
  await assert.rejects(run('mark_example', { scope: 'reference', reference: 'media/ref.mp4', t: 9, verdict: 'bad', note: 'x' }), /outside/);
  await assert.rejects(
    run('mark_example', { scope: 'reference', reference: 'media/ref.mp4', t: 1, region: { x: 300, y: 0, w: 100, h: 10 }, verdict: 'bad', note: 'x' }),
    /outside the 320×180/,
  );
  await assert.rejects(run('mark_example', { scope: 'reference', reference: '../x.mp4', t: 1, verdict: 'bad', note: 'x' }), /outside the project/);
});

test('a video elsewhere on disk is linked, not copied, and streams by range', async () => {
  const r = await run('link_reference', { path: linked });
  assert.equal(r.path, linked);
  assert.ok(!fs.readdirSync(path.join(ctx.project.dir, 'media')).includes('elsewhere.mp4'));
  assert.ok((await run('list_references', {})).some((x: any) => x.path === linked));
  const server = (await import('node:http')).createServer(createHandler(ctx.project, { registry, ctx }));
  await new Promise<void>((ok) => server.listen(0, ok));
  const port = (server.address() as { port: number }).port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/reference?path=${encodeURIComponent(linked)}`, { headers: { range: 'bytes=0-99' } });
    assert.equal(res.status, 206);
    assert.equal((await res.arrayBuffer()).byteLength, 100);
    const other = await fetch(`http://127.0.0.1:${port}/reference?path=${encodeURIComponent('/etc/hosts')}`);
    assert.equal(other.status, 403);
  } finally {
    server.close();
  }
});
