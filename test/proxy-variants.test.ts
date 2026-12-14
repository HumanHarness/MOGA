import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { sweep, IN_USE_MS } from '../ops/footage-cache.ts';
import { proxyVariant, readVariant, selectVariant, writeVariant, type ProxyProbe } from '../ops/proxy-variants.ts';

const sample: ProxyProbe = { times: [0, 0.04, 0.16], end: 0.2, width: 320, height: 180, codec: 'h264', pixFmt: 'yuv420p' };
const normal = { size: 720, format: 'h264' } as const;
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-variants-'));
  const src = 'one/人.mp4';
  for (const s of [src, 'two/人.mp4']) {
    const f = path.join(dir, s);
    fs.mkdirSync(path.dirname(f));
    fs.writeFileSync(f, 'original');
    fs.utimesSync(f, 1_700_000_000, 1_700_000_000);
  }
  return proxyVariant(dir, src, normal);
}
const encode = async (tmp: string) => {
  fs.writeFileSync(tmp, 'encoded');
  return { source: sample, proxy: sample, encoder: 'libx264' as const };
};

test('a preview index keeps its own bytes across size changes and never borrows another source', async () => {
  const v = setup();
  const { dir, src } = v;
  const signal = new AbortController().signal;
  const smaller = proxyVariant(dir, src, { size: 540, format: 'h264' });
  const other = proxyVariant(dir, 'two/人.mp4', normal);
  const legacy = path.join(path.dirname(v.out), '_.mp4-8-1700000000000.proxy');
  fs.mkdirSync(legacy, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'done'), JSON.stringify(sample));
  fs.writeFileSync(path.join(legacy, 'proxy.mp4'), 'encoded');
  assert.equal(selectVariant(dir, src, normal), null);
  await writeVariant(v, signal, encode);
  assert.notEqual(v.sourceProbe, other.sourceProbe);
  assert.equal(selectVariant(dir, other.src, normal), null);
  assert.equal(selectVariant(dir, src, smaller.spec)?.file, v.file);
  await writeVariant(smaller, signal, encode);
  assert.equal(selectVariant(dir, src, smaller.spec)?.file, smaller.file);
  assert.equal(selectVariant(dir, src, smaller.spec, v.id)?.file, v.file);
  assert.equal(selectVariant(dir, src, { size: 720, format: 'prores' }), null);
  assert.equal(selectVariant(dir, src, normal, '../../other'), null);
  fs.writeFileSync(v.file, 'bad');
  assert.equal(readVariant(v), null);
  assert.equal(selectVariant(dir, src, normal, v.id), null);
  assert.equal(selectVariant(dir, src, normal)?.file, smaller.file);
  fs.writeFileSync(v.source, 'replaced');
  fs.utimesSync(v.source, 1_700_000_000, 1_700_000_000);
  assert.equal(readVariant(smaller), null);
  assert.equal(selectVariant(dir, src, normal), null);
});

test('a failed, cancelled or outdated encode never publishes a partial result', async () => {
  const v = setup();
  const control = new AbortController();
  for (const change of [{ codec: 'prores' }, { height: 192 }, { times: [0, 0.04] }, { times: [0, 0.04, 0.08] }, { times: [0, 0.16, 0.04] }]) {
    await assert.rejects(
      writeVariant(v, control.signal, async (tmp) => ({ ...(await encode(tmp)), proxy: { ...sample, ...change } })),
      /proxy/i,
    );
    assert.equal(readVariant(v), null);
  }
  await assert.rejects(
    writeVariant(v, control.signal, async (tmp) => {
      const result = await encode(tmp);
      assert.equal(readVariant(v), null);
      control.abort();
      return result;
    }),
    /abort/i,
  );
  await assert.rejects(
    writeVariant(v, new AbortController().signal, async (tmp) => {
      fs.appendFileSync(v.source, 'modified');
      return encode(tmp);
    }),
    /source changed/,
  );
  assert.deepEqual(fs.readdirSync(v.out), []);
  assert.equal(fs.existsSync(v.out + '.writer'), false);
});

test('competing processes encode once, reclaim a dead writer, and leave open native readers alone', async () => {
  const v = setup();
  const lock = v.out + '.writer';
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, '.part-2147483647.dead'), '');
  const run = () =>
    promisify(execFile)(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
    import {writeVariant} from './ops/proxy-variants.ts';
    import fs from 'node:fs';
    const v=${JSON.stringify(v)};
    await writeVariant(v,AbortSignal.timeout(10000),async tmp=>{
      fs.appendFileSync(v.source+'.runs','x');
      await new Promise(resolve=>setTimeout(resolve,250));
      fs.writeFileSync(tmp,'encoded');
      return {source:${JSON.stringify(sample)},proxy:${JSON.stringify(sample)},encoder:'libx264'};
    });
  `,
      ],
      { timeout: 15000 },
    );
  await Promise.all([run(), run()]);
  assert.equal(fs.readFileSync(v.source + '.runs', 'utf8'), 'x');
  assert.deepEqual(readVariant(v)?.times, sample.times);
  const pin = path.join(v.out, `.part-${process.pid}.reader-12`);
  fs.writeFileSync(pin, '');
  const root = path.dirname(v.out);
  assert.deepEqual(sweep(root, Date.now() + IN_USE_MS + 1000, 0), []);
  fs.unlinkSync(pin);
  assert.deepEqual(sweep(root, Date.now() + IN_USE_MS + 1000, 0), [v.out]);
});
