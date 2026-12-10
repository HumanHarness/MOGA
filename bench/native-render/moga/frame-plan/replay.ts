// Offline CPU consumer of the serialized plan. Video decode is explicitly software and addressed
// by original PTS. The code plane is a straight-alpha PNG of the isolated HTML/JS element.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import type { Element, FramePlan } from './plan.ts';
import { digest } from './media.ts';

export function plateFile(p: FramePlan, e: Element & { type: 'code' }) {
  const key = [p.revision, p.fps, e.id, e.w, e.h, e.html, e.seed, e.localFrame, e.params];
  return 'code/' + digest(JSON.stringify(key)) + '.png';
}
function rgb(color: string) {
  assert.match(color, /^#[0-9a-f]{6}$/i);
  return Buffer.from(color.slice(1), 'hex');
}
export function replay(plan: FramePlan, projectDir: string, bundleDir: string): PNG {
  const out = new PNG({ width: plan.width, height: plan.height });
  out.data.fill(Buffer.from([...rgb(plan.background), 255]));
  for (const e of plan.elements) {
    const left = e.x - e.w / 2,
      top = e.y - e.h / 2;
    assert.ok([left, top, e.w, e.h].every(Number.isInteger) && e.scale === 1 && e.rotate === 0, 'CPU tracer needs unscaled, pixel-aligned rectangles');
    let plane: PNG | undefined;
    if (e.type === 'video') {
      // select uses the input stream clock. Refuse if the requested sample was not decoded.
      assert.match(e.timeBase, /^\d+\/\d+$/);
      assert.ok(Number.isSafeInteger(e.pts));
      const png = execFileSync('ffmpeg', [
        '-v',
        'error',
        '-hwaccel',
        'none',
        '-threads',
        '1',
        '-copyts',
        '-i',
        path.join(projectDir, e.src),
        '-map',
        '0:v:0',
        '-vf',
        `settb=${e.timeBase},select=eq(pts\\,${e.pts})`,
        '-frames:v',
        '1',
        '-threads',
        '1',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        'pipe:1',
      ]);
      plane = PNG.sync.read(png);
    } else if (e.type === 'code') {
      plane = PNG.sync.read(fs.readFileSync(path.join(bundleDir, plateFile(plan, e))));
    }
    if (plane) assert.deepEqual([plane.width, plane.height], [e.w, e.h], 'plane size');
    const fill = e.type === 'shape' ? rgb(e.fill) : null;
    for (let y = Math.max(0, top); y < Math.min(plan.height, top + e.h); y++) {
      for (let x = Math.max(0, left); x < Math.min(plan.width, left + e.w); x++) {
        const src = ((y - top) * e.w + x - left) * 4,
          dst = (y * plan.width + x) * 4;
        const alpha = e.opacity * (plane ? plane.data[src + 3]! / 255 : 1);
        for (let k = 0; k < 3; k++) {
          const value = plane ? plane.data[src + k]! : fill![k]!;
          out.data[dst + k] = Math.round(value * alpha + out.data[dst + k]! * (1 - alpha));
        }
      }
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [bundleDir, projectDir, frame, file] = process.argv.slice(2);
  if (!bundleDir || !projectDir || !/^\d+$/.test(frame ?? '') || !file) throw new Error('replay.ts <bundleDir> <projectDir> <frameIndex> <out.png>');
  const manifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'plans.json'), 'utf8'));
  const plan = manifest.frames[Number(frame)] as FramePlan;
  assert.ok(plan && plan.frameIndex === Number(frame) && plan.revision === manifest.revision, 'unknown frame/revision');
  for (const e of plan.elements)
    if (e.type === 'video') assert.equal(digest(fs.readFileSync(path.join(projectDir, e.src))), manifest.sources[e.src].sha256, 'source revision');
  fs.writeFileSync(file, PNG.sync.write(replay(plan, projectDir, bundleDir)));
}
