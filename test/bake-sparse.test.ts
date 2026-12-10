// The normal desktop bake, including its one-second encoder. A second project has never seen the old film.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from './slow-test.ts';
import { capture, stopCapture } from '../ops/capture-mac.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { bakeEvents, type BakeProgress } from '../ops/registry/bake.ts';

const composition = 'overlap';
// With #924's evaluated placement keys, exercise the same edit on a layer visible for the whole film.
const pulse = process.env.MOGA_BAKE_PULSE === '1';
const film = (x: number) => ({
  version: 2,
  meta: { width: 160, height: 96, duration: 3, fps: 30, background: '#102030' },
  elements: [
    { id: 'plate', type: 'shape', props: { x: 80, y: 48, w: 100, h: 70, fill: '#008844' } },
    { id: 'moving', type: 'shape', props: { y: 45, w: 24, h: 32, fill: '#0088ff' }, anim: [{ prop: 'x', at: 0, dur: 3, from: 20, to: 140, ease: 'linear' }] },
    {
      id: 'flash',
      type: 'shape',
      ...(pulse
        ? {
            anim: [
              { prop: 'x', at: '44f', dur: 1 / 30, from: 45, to: x, ease: 'linear' },
              { prop: 'x', at: '45f', dur: 1 / 30, from: x, to: 45, ease: 'linear' },
            ],
          }
        : { start: '45f', end: '46f' }),
      props: { x: pulse ? 45 : x, y: 48, w: 24, h: 24, fill: '#ff0000' },
    },
  ],
});

function project(x: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sparse-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Sparse preview' }));
  fs.writeFileSync(path.join(dir, 'compositions', composition + '.json'), JSON.stringify(film(x)));
  return createContext(dir);
}
type Result = { drawn: number; reused: number; baked: number; encodes: number; kept: number; keys: Record<number, string>; ms: number };
const bake = (ctx: ReturnType<typeof project>, extra = {}) => registry.run('bake', { composition, keys: true, views: 1, ...extra }, ctx) as Promise<Result>;
const counts = (r: Result) => {
  assert.equal(r.baked, r.encodes);
  return [r.drawn, r.reused, r.encodes, r.kept];
};
function decode(file: string) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=time_base:frame=pts', '-of', 'json', file], { encoding: 'utf8' }));
  const [num, den] = probe.streams[0].time_base.split('/').map(Number);
  assert.deepEqual(
    probe.frames.map((f: { pts: number }) => (f.pts * num * 30) / den),
    Array.from({ length: 30 }, (_, n) => n),
  );
  return execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], { encoding: 'utf8' })
    .split('\n')
    .filter((l) => !l.startsWith('#') && l);
}
for (const backend of ['WebKit', 'Chromium']) {
  test(
    backend + ' rebakes only the edited frame of an overlapping film and matches a cold bake',
    { skip: backend === 'WebKit' && (process.platform !== 'darwin' || process.env.MOGA_CAPTURE === 'off') },
    async (t) => {
      const mac = backend === 'WebKit';
      if (!mac) {
        process.env.MOGA_CAPTURE = 'off';
        stopCapture();
      }
      const cap = capture();
      assert.equal(!!cap, mac);
      const requests: number[] = [];
      if (cap) {
        const original = cap.frames.bind(cap);
        t.mock.method(cap, 'frames', (...args: Parameters<typeof original>) => {
          requests.push(...args[4]);
          return original(...args);
        });
      }
      const ctx = project(45);
      const other = project(105);
      t.after(async () => {
        stopCapture();
        await ctx.renderer.close();
        await other.renderer.close();
      });
      const dir = path.join(ctx.outDir, 'baked');
      const doc = path.join(ctx.project.dir, 'compositions', composition + '.json');
      const originalDoc = fs.readFileSync(doc);
      // Revise the project while the first second is underway. All three outputs must still describe the requested film.
      const change = () => fs.writeFileSync(doc, JSON.stringify(film(105)));
      bakeEvents.once('bake', change);
      let cold: Result;
      try {
        cold = await bake(ctx);
      } finally {
        bakeEvents.off('bake', change);
        fs.writeFileSync(doc, originalDoc);
      }
      assert.deepEqual(counts(cold), [90, 0, 3, 0]);
      assert.deepEqual(counts(await bake(ctx)), [0, 0, 0, 3]);
      const original = decode(path.join(dir, cold.keys[1] + '.mp4'));
      const frameDir = path.join(dir, 'frames');
      const frameBytes = !fs.existsSync(frameDir)
        ? 0
        : fs
            .readdirSync(frameDir)
            .filter((f) => f.endsWith('.rgba.z'))
            .reduce((b, f) => b + fs.statSync(path.join(frameDir, f)).size, 0);
      assert.equal(frameBytes > 0, mac);
      // Lose two intermediates, including a valid native frame filed under another frame's name.
      const cacheDir = mac ? frameDir : ctx.renderer.cacheDir();
      const pictures = fs.readdirSync(cacheDir).filter((f) => f.endsWith(mac ? '.rgba.z' : '.png'));
      assert.equal(pictures.length, 90);
      fs.rmSync(path.join(cacheDir, pictures[0]!));
      if (mac) fs.copyFileSync(path.join(cacheDir, pictures[2]!), path.join(cacheDir, pictures[1]!));
      else fs.rmSync(path.join(cacheDir, pictures[1]!));
      for (const key of Object.values(cold.keys)) fs.rmSync(path.join(dir, key + '.mp4'));
      assert.deepEqual(counts(await bake(ctx)), [2, 88, 3, 0]);
      assert.deepEqual(decode(path.join(dir, cold.keys[1] + '.mp4')), original);
      await registry.run('put_composition', { name: composition, composition: film(105) }, ctx);
      requests.length = 0;
      const edited = await bake(ctx);
      assert.deepEqual(counts(edited), [1, 29, 1, 2]);
      if (mac) assert.deepEqual(requests, [45]);
      assert.equal(edited.keys[0], cold.keys[0]);
      assert.notEqual(edited.keys[1], cold.keys[1]);
      assert.equal(edited.keys[2], cold.keys[2]);
      const clean = await bake(other);
      assert.deepEqual(counts(clean), [90, 0, 3, 0]);
      assert.deepEqual(clean.keys, edited.keys);
      for (const second of [0, 1, 2]) {
        const name = edited.keys[second] + '.mp4';
        const frames = decode(path.join(dir, name));
        assert.deepEqual(frames, decode(path.join(other.outDir, 'baked', name)));
        if (second === 1) assert.notEqual(frames[15], original[15]);
      }
      t.diagnostic(`${backend} cold ${cold.ms}ms, one-frame edit ${edited.ms}ms, cold rebuild ${clean.ms}ms, WebKit intermediates ${frameBytes} bytes`);
      // Abort a changed second after input has begun. Previously published seconds and the index remain usable.
      const prior = fs.readFileSync(path.join(dir, 'index.json'), 'utf8');
      await registry.run('put_composition', { name: composition, composition: film(115) }, ctx);
      const controller = new AbortController();
      const abort = (e: BakeProgress) => {
        if (e.request === 'cancel-sparse') controller.abort();
      };
      bakeEvents.on('bake', abort);
      try {
        await assert.rejects(bake({ ...ctx, signal: controller.signal }, { seconds: [1], fresh: true, request: 'cancel-sparse' }));
      } finally {
        bakeEvents.off('bake', abort);
      }
      assert.equal(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'), prior);
      assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.part')));
      if (mac) assert.ok(!fs.readdirSync(frameDir).some((f) => f.endsWith('.part')));
      assert.equal((await bake(ctx, { seconds: [1] })).baked, 1);
      if (mac) {
        // A native failure halfway through a second must restart the encode entirely on the fallback backend.
        const failing = capture()!;
        const frames = failing.frames.bind(failing);
        t.mock.method(failing, 'frames', async (...args: Parameters<typeof frames>) => {
          const [url, w, h, fit, requested, views, got, signal] = args;
          await frames(url, w, h, fit, requested.slice(0, 1), views, got, signal);
          throw new Error('injected capture failure');
        });
        const recovered = await bake(ctx, { fresh: true, seconds: [1] });
        assert.equal(recovered.encodes, 2);
        assert.equal(recovered.drawn, 31);
        assert.equal(capture(), null);
        const fallback = project(115);
        try {
          const coldFallback = await bake(fallback, { seconds: [1] });
          assert.deepEqual(decode(path.join(dir, recovered.keys[1] + '.mp4')), decode(path.join(fallback.outDir, 'baked', coldFallback.keys[1] + '.mp4')));
        } finally {
          await fallback.renderer.close();
        }
      }
    },
  );
}
