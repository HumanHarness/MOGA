// Code layers (runtime/code.ts): a page the author writes, driven by its own seek, its libraries, or virtual clocks.
// Needs Chromium, so it runs with the render tests in local `pnpm check`.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { MG } from '../ops/project.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject('code'));
const { PNG } = await import('pngjs');
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

// pixels that differ by more than a rounding (edges a compositor smooths a little differently) between two pictures
const differ = (a: Buffer, b: Buffer) => {
  const A = PNG.sync.read(a),
    B = PNG.sync.read(b);
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4)
    if (Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])) > 48) n++;
  return n / (A.width * A.height);
};
const same = (a: Buffer, b: Buffer) => differ(a, b) < 0.0005;
const still = async (t: number[]) => {
  const r = await run('still', { composition: 'code', t });
  return Object.fromEntries(r.map((x: { t: number; file: string }) => [x.t, fs.readFileSync(path.join(ctx.project.dir, x.file))]));
};

test('each page is driven the way it offers: seek, adapter (CSS animations) or clock', async () => {
  const p = await ctx.renderer.page({ composition: 'code' });
  try {
    const drive = async (t: number, layer: string) => {
      await p.evaluate((x) => window.renderFrame(x), t);
      return p.evaluate((l) => document.querySelector<HTMLIFrameElement>(`[data-layer="${l}"] iframe`)?.dataset.drive, layer);
    };
    assert.equal(await drive(1, 'knot'), 'seek');
    assert.equal(await drive(5, 'burst'), 'clock');
    assert.equal(await drive(9, 'dots-dots'), 'adapter');
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
  }
});

test('Code keeps its document when native configuration keys arrive in a different order', async () => {
  const p = await ctx.renderer.page({ composition: 'code' });
  try {
    const loads = await p.evaluate(async (modulePath) => {
      const { CodeFrame } = (await import(modulePath)) as typeof import('../runtime/code.ts');
      const host = document.body.appendChild(document.createElement('div'));
      const plane = new CodeFrame(host);
      const html = '<script>window.seek = () => {};</script>';
      const base = new URL('/', location.href).href;
      const cfg = { fps: 60, width: 20, height: 20, seed: 1, drive: 'seek', theme: 'light', colors: { ink: '#111', paper: '#fff' } } as const;
      await plane.show(html, cfg, base, 0);
      let changes = 0;
      plane.frame.addEventListener('load', () => changes++);
      const reordered = { colors: { paper: '#fff', ink: '#111' }, theme: cfg.theme, drive: cfg.drive, seed: 1, height: 20, width: 20, fps: 60 };
      await plane.show(html, reordered, base, 100);
      const afterReorder = changes;
      reordered.colors.ink = '#333';
      await plane.show(html, reordered, base, 200);
      const afterColor = changes;
      reordered.width = 40;
      await plane.show(html, reordered, base, 300);
      const afterWidth = changes;
      reordered.colors.paper = '#eee';
      await plane.show(html, reordered, base, 400);
      plane.dispose();
      host.remove();
      return [afterReorder, afterColor, afterWidth, changes];
    }, '/runtime/code.ts');
    assert.deepEqual(loads, [0, 1, 2, 3]);
  } finally {
    await p.close();
  }
});

test('a clock-driven page gives the same frame whatever order frames are asked in', async () => {
  // 4.5 s then 6 s steps forward; 6 s then 4.5 s reloads the page and steps again; 6 s alone starts fresh
  const a = await still([4.5, 6]);
  const b = await still([6, 4.5]);
  const c = await still([6]);
  assert.ok(same(a[6], b[6]) && same(a[6], c[6]), 'frame at 6 s differs by order');
  assert.ok(same(a[4.5], b[4.5]), 'frame at 4.5 s differs by order');
  assert.ok(!same(a[4.5], a[6]), 'the page did not move');
});

test('seek and adapter pages give the same frame in any order', async () => {
  const a = await still([1, 3, 9, 10.5]);
  const b = await still([10.5, 9, 3, 1]);
  for (const t of [1, 3, 9, 10.5]) assert.ok(same(a[t], b[t]), `frame at ${t} s differs by order`);
  assert.ok(!same(a[1], a[3]), 'the three.js scene did not move');
  assert.ok(!same(a[9], a[10.5]), 'the CSS animation did not move');
});

test('add_code adds a page from a file; lint names a network load and a page on its own clock', async () => {
  const f = path.join(ctx.project.dir, 'spin.html');
  fs.writeFileSync(f, '<script type="module">import * as T from "https://cdn.example.com/three.js"; requestAnimationFrame(() => {});</script>');
  const r = await run('add_code', { composition: 'code', into: 'dots', id: 'spin', file: 'spin.html', w: 400, h: 300, x: 300, y: 900 });
  assert.deepEqual(r.box, { x: 300, y: 900, w: 400, h: 300 });
  const issues = (await run('lint', { composition: 'code', render: false })).issues.filter((x: any) => x.element === 'spin');
  assert.deepEqual(issues.map((x: any) => x.rule).sort(), ['code/clock', 'code/network']);
  await assert.rejects(run('add_code', { composition: 'code', html: '<p>x</p>', file: 'spin.html' }), /one of the two/);
  // the same id again: the file edited and added again replaces the page, and the box stays
  fs.writeFileSync(f, '<canvas></canvas><script>window.seek = () => {};</script>');
  const again = await run('add_code', { composition: 'code', id: 'spin', file: 'spin.html' });
  assert.equal(again.updated, true);
  assert.deepEqual(again.box, { x: 300, y: 900, w: 400, h: 300 });
  const lint = (await run('lint', { composition: 'code', render: false })).issues.filter((x: any) => x.element === 'spin');
  assert.deepEqual(lint, []);
  await assert.rejects(run('add_code', { composition: 'code', id: 'dots', html: '<p>x</p>' }), /already/);
});

test('a code layer renders alone and transparent: cut to its box, its ground left out, alpha kept', async () => {
  const frameAt = (file: string, codec: string[], t: number) => {
    const out = path.join(ctx.project.dir, 'out', `alpha-${t}.png`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...codec, '-ss', String(t), '-i', path.join(ctx.project.dir, file), '-frames:v', '1', out]);
    return PNG.sync.read(fs.readFileSync(out));
  };
  // what share of a frame is see-through, and what share solid
  const alpha = (p: { data: Buffer; width: number; height: number }) => {
    let clear = 0,
      solid = 0;
    for (let i = 3; i < p.data.length; i += 4) {
      if (p.data[i] === 0) clear++;
      else if (p.data[i] === 255) solid++;
    }
    const n = p.width * p.height;
    return { clear: clear / n, solid: solid / n };
  };
  // the knot alone, without its time: its own stretch, 0 to 4 s (not the composition's 12 s)
  assert.deepEqual((({ from, to }) => [from, to])(MG.frameRange(ctx.project.compiled({ composition: 'code' }), { element: 'knot' })), [0, 4]);
  // a few frames of it, not all 120: each is a 1080p three.js frame drawn without a GPU, so its 4 s took 40-90 s on a
  // busy machine for one frame looked at (#628)
  const part = { composition: 'code', element: 'knot', alone: true, transparent: true, quality: 'draft', from: 1.9, to: 2.1 };
  const webm = await run('render', part);
  assert.equal(webm.out, 'out/code-knot.webm');
  assert.deepEqual([webm.from, webm.to], [1.9, 2.1]);
  const w = frameAt(webm.out, ['-c:v', 'libvpx-vp9'], 0.1);
  // the knot's box (1600 × 800), not the composition's 1920 × 1080; the title beside it is not in the picture
  assert.deepEqual([w.width, w.height], [1600, 800]);
  const a = alpha(w);
  assert.ok(a.clear > 0.5 && a.solid > 0.05, `the knot over nothing: ${JSON.stringify(a)}`);

  const mov = await run('render', { ...part, encode: { codec: 'prores' } });
  assert.equal(mov.out, 'out/code-knot.mov');
  const m = frameAt(mov.out, [], 0.1);
  assert.deepEqual([m.width, m.height], [1600, 800]);
  assert.ok(alpha(m).clear > 0.5);

  // an H.264 video has no alpha channel to keep transparency in
  await assert.rejects(run('render', { composition: 'code', transparent: true, encode: { codec: 'h264' } }), /keeps no transparency/);
  await assert.rejects(run('render', { composition: 'code', alone: true }), /name it with element/);
  await assert.rejects(run('render', { composition: 'code', transparent: true, out: 'out/x.mp4' }), /\.webm file/);
});
