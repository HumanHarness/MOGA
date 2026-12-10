import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from './slow-test.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { bakeSegmentKeyer } from '../core/bake-key.ts';

test('the render pages bake each preview resolution at its own detail and reuse it on return', async (t) => {
  process.env.MOGA_CAPTURE = 'off';
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-resolution-'));
  fs.mkdirSync(path.join(project, 'compositions'));
  fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Preview resolution' }));
  const ctx = createContext(project);
  t.after(async () => {
    await ctx.renderer.close();
    fs.rmSync(project, { recursive: true, force: true });
  });
  const composition = 'bake-detail';
  await registry.run(
    'put_composition',
    {
      name: composition,
      composition: {
        version: 2,
        meta: { width: 322, height: 182, duration: 1, fps: 2, theme: 'light' },
        elements: [
          {
            id: 'detail',
            type: 'code',
            start: 0,
            end: 1,
            props: {
              x: 161,
              y: 91,
              w: 322,
              h: 182,
              html: `<body><script>window.seek = () => {
          document.body.style.background = MOGA_CODE.previewScale === 0.5 ? '#ff0000' : '#0000ff';
        }</script></body>`,
            },
          },
        ],
      },
    },
    ctx,
  );
  const c = ctx.project.compiled({ composition });
  const dir = path.join(ctx.outDir, 'baked');
  const run = (scale: number, previewScale: number, fresh = false) =>
    registry.run('bake', { composition, motion: 'off', scale, previewScale, fresh }, ctx) as Promise<{ baked: number; kept: number }>;
  const inspect = (scale: number, previewScale: number, width: number, height: number) => {
    const file = path.join(dir, bakeSegmentKeyer(c, 'light', 'off', scale, previewScale)(0) + '.mp4');
    const {
      streams: [s],
    } = JSON.parse(
      execFileSync(
        'ffprobe',
        ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'json', file],
        { encoding: 'utf8' },
      ),
    );
    assert.deepEqual([s.width, s.height, Number(s.nb_read_frames)], [width, height, 2]);
    const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    const [expected, other] = previewScale === 0.5 ? [rgb[0], rgb[2]] : [rgb[2], rgb[0]];
    assert.ok(expected > 200 && other < 50, `unexpected RGB ${[...rgb]} at scale ${scale}, detail ${previewScale}`);
    return fs.readFileSync(file);
  };
  assert.equal((await run(0.5, 0.5)).baked, 1);
  const half = inspect(0.5, 0.5, 162, 92);
  assert.equal((await run(0.25, 0.25)).baked, 1);
  inspect(0.25, 0.25, 80, 46);
  // A change to code detail alone affects these pixels too, even at an identical encoded size.
  assert.equal((await run(0.25, 0.5)).baked, 1);
  inspect(0.25, 0.5, 80, 46);
  const back = await run(0.5, 0.5);
  assert.deepEqual([back.kept, back.baked], [1, 0]);
  assert.deepEqual(inspect(0.5, 0.5, 162, 92), half);
  await Promise.all([run(0.5, 0.5, true), run(0.5, 0.5, true)]);
  inspect(0.5, 0.5, 162, 92);
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.part')).length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).segments.length, 3);
});
