import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { preferSoftwareProxy } from '../ops/proxy.ts';
import { observe, resolved } from '../ops/proxy-settings.ts';
import type { ProxyDemand, ProxySize } from '../ops/proxy-work.ts';

const base: ProxyDemand = {
  window: 'one',
  busy: false,
  playing: true,
  clips: [{ src: 'media/a.mp4', at: 0 }],
  width: 1600,
  height: 900,
  fps: 30,
  late: false,
  sampleSeconds: 5,
};
const state = () => ({ size: 720 as ProxySize, high: 0, low: 0, changed: -Infinity, last: -Infinity });
test('automatic size uses sustained decode misses and a longer stable recovery, ignoring seeks and isolated pressure', () => {
  const s = state();
  function sample(t: number, rate: number, d: Partial<ProxyDemand> = {}, room = true) {
    observe(s, { ...base, decodeLateRate: rate, ...d }, t * 1000, room);
    return s.size;
  }
  assert.equal(sample(5, 0.03), 720);
  assert.equal(sample(10, 0.03, { busy: true }), 720);
  assert.equal(sample(15, 0.03), 720);
  assert.equal(sample(20, 0.04), 540);
  for (let t = 25; t < 80; t += 5) assert.equal(sample(t, 0), 540);
  assert.equal(sample(80, 0), 720);
  for (let t = 85; t <= 145; t += 5) assert.equal(sample(t, 0, {}, false), 720);
  for (let t = 150; t < 175; t += 5) assert.equal(sample(t, 0), 720);
  assert.equal(sample(175, 0), 1080);
});
test('failure to improve at the lower size suppresses oscillation', () => {
  const s = state();
  for (let i = 1; i <= 25; i++) observe(s, { ...base, decodeLateRate: i <= 4 ? 0.1 : 0 }, 5000 * i, true);
  assert.equal(s.size, 540);
});
test('proxy preferences are local, browser capability is explicit and unlinked paths are refused', async (t) => {
  const dir = tmpProject();
  const before = fs.readFileSync(path.join(dir, 'moga.json'));
  const old = process.env.MOGA_HOME;
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-proxy-home-'));
  const ctx = { ...createContext(dir), surface: 'http' as const };
  t.after(async () => {
    await ctx.renderer.close();
    if (old === undefined) delete process.env.MOGA_HOME;
    else process.env.MOGA_HOME = old;
  });
  const call = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
  assert.deepEqual(await call('proxy_settings', {}), {
    mode: 'auto',
    size: 'auto',
    format: 'h264',
    effectiveSize: 720,
    formats: { h264: true, prores: false, dnxhr: false },
  });
  for (const format of ['prores', 'dnxhr']) await assert.rejects(call('proxy_settings', { format }), /H.264/);
  for (const size of [540, 720, 1080])
    for (const mode of ['original', 'proxy', 'auto']) {
      await call('proxy_settings', { mode, size });
      assert.deepEqual(resolved(dir), { mode, size, format: 'h264' });
    }
  const outside = path.join(process.env.MOGA_HOME, 'private.mp4');
  fs.writeFileSync(outside, 'private');
  await assert.rejects(call('create_proxy', { src: outside }), /linked reference/);
  await call('proxy_demand', { ...base, clips: [{ src: outside, at: 0 }] });
  assert.deepEqual(ctx.renderer.list(), []);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'moga.json')), before);
});

test('only short Windows H.264 previews within the measured size use the software slot first', () => {
  const hd = { format: 'h264', size: 720 } as const;
  assert.ok(preferSoftwareProxy('win32', hd, 1920, 1080, 120));
  assert.ok(preferSoftwareProxy('win32', { ...hd, size: 540 }, 1080, 1920, 96));
  assert.ok(!preferSoftwareProxy('win32', hd, 1920, 1080, 121));
  assert.ok(!preferSoftwareProxy('win32', hd, 1080, 1922, 120));
  assert.ok(!preferSoftwareProxy('win32', hd, 1920, 1082, 120));
  assert.ok(!preferSoftwareProxy('win32', { ...hd, size: 1080 }, 1920, 1080, 120));
  assert.ok(!preferSoftwareProxy('win32', { ...hd, format: 'prores' }, 1920, 1080, 120));
  assert.ok(!preferSoftwareProxy('linux', hd, 1920, 1080, 120));
  assert.ok(!preferSoftwareProxy('darwin', hd, 1920, 1080, 120));
});
