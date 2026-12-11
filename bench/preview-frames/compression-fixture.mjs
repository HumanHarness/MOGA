import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import { readFrame } from '../../ops/preview-rgba.ts';

export const scenes = ['footage', 'video', 'photo', 'graphics'];
export const fps = 8;
export const scales = [1, 0.5];

export function project(tmp) {
  const dir = path.join(tmp, 'project');
  for (const d of ['media', 'compositions']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Compression trial' }));
  const media = path.resolve(import.meta.dirname, '../../examples/sample/media');
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-threads',
    '1',
    '-i',
    path.join(media, 'studio-take.webm'),
    '-t',
    '1',
    '-vf',
    'fps=8,scale=1920:1200,crop=1920:1080',
    '-filter_threads',
    '1',
    '-an',
    '-threads',
    '1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'media/take.mp4'),
  ]);
  const footage = path.resolve(import.meta.dirname, '../../out/bench/Jellyfish_1080_10s_5MB.mp4');
  assert.equal(createHash('sha256').update(fs.readFileSync(footage)).digest('hex'), '1d17815c748e974a9fad25d67d1901d0a2160fd6c7052640ac66670f64d67171');
  fs.copyFileSync(footage, path.join(dir, 'media/footage.mp4'));
  fs.copyFileSync(path.join(media, 'coffee.webp'), path.join(dir, 'media/coffee.webp'));
  for (const scene of scenes) {
    const elements = [];
    if (scene !== 'graphics')
      elements.push({
        id: 'back',
        type: scene === 'photo' ? 'image' : 'video',
        props: {
          src: scene === 'photo' ? '/media/coffee.webp' : scene === 'footage' ? '/media/footage.mp4' : '/media/take.mp4',
          x: 960,
          y: 540,
          w: 1920,
          h: 1080,
        },
      });
    for (let i = 0; i < 24; i++)
      elements.push({ id: 'tile' + i, type: 'shape', props: { x: 80 + i * 41, y: 80 + i * 19, w: 92, h: 40, fill: i % 2 ? '#ff741a' : '#5052d6' } });
    elements.push(
      { id: 'title', type: 'text', props: { x: 620, y: 870, text: 'Frame preview', fontSize: 56 } },
      {
        id: 'mark',
        type: 'shape',
        props: { x: 80, y: 65, w: 35, h: 36, fill: '#00ff04' },
        anim: [{ prop: 'x', at: 0, from: 80, to: 760, ease: 'linear', dur: 1 }],
      },
    );
    fs.writeFileSync(
      path.join(dir, 'compositions', scene + '.json'),
      JSON.stringify({
        version: 2,
        meta: { width: 1920, height: 1080, fps, duration: 1, background: '#182437' },
        elements,
      }),
    );
  }
  return createContext(dir);
}

export async function bake(ctx, scene, scale) {
  const t = performance.now();
  const result = await registry.run('bake', { composition: scene, scale, previewScale: scale, views: 1, fresh: true }, ctx);
  const ms = performance.now() - t;
  assert.equal(result.drawn, fps);
  assert.equal(result.reused, 0);
  assert.equal(result.encodes, 0);
  const [part] = result.frameParts;
  assert.equal(part.width, 1920 * scale);
  assert.equal(part.height, 1080 * scale);
  assert.equal(new Set(part.files).size, fps);
  return { part, ms };
}

export async function frame(ctx, part, n) {
  const file = path.join(ctx.outDir, 'baked/frames', part.files[n] + '.rgba.z');
  const bytes = await readFrame(file, part.width * part.height * 4);
  assert.ok(bytes);
  return bytes;
}
