import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from './slow-test.ts';
import { softwareH264 } from '../ops/ffmpeg.ts';
import { proxyProbe } from '../ops/references.ts';
import { proxyArgs, proxyVariant, writeVariant, readVariant, type Encoder } from '../ops/proxy-variants.ts';
import type { ProxySpec } from '../ops/proxy-work.ts';

/** What makes the clips: another ffmpeg where the one tested has no x264 or x265 (the Linux app's, in CI). */
const fixtures = process.env.MOGA_FIXTURE_FFMPEG ?? 'ffmpeg';

async function make(dir: string, src: string, spec: ProxySpec, encoder: Encoder) {
  const v = proxyVariant(dir, src, spec);
  const signal = new AbortController().signal;
  const source = await proxyProbe(v.source, v.sourceProbe, signal, true);
  await writeVariant(v, signal, async (tmp) => {
    const args = proxyArgs(v.source, tmp, source.timeBase, encoder, spec.size, source.fullRange);
    assert.match(args[args.indexOf('-enc_time_base') + 1]!, /^[1-9]\d*\/[1-9]\d*$/);
    execFileSync('ffmpeg', args);
    const proxy = await proxyProbe(tmp, tmp + '.probe.json', signal, false);
    return { source, proxy, encoder };
  });
  const marker = readVariant(v)!;
  assert.equal(marker.encoder, encoder);
  assert.deepEqual(marker.times, source.times);
  assert.equal(marker.end, source.end);
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', v.file, '-vf', 'scale=2:2,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  assert.equal(bytes.length, source.times.length * 4);
  return [marker.width, marker.height];
}

test('all three local formats retain upright variable-rate frames through the final picture from a nonzero start', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-formats-'));
  const base = path.join(dir, 'base.mp4');
  execFileSync(fixtures, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=25:duration=0.4',
    '-vf',
    "select='not(eq(n,3)+eq(n,4))'",
    '-fps_mode',
    'vfr',
    '-c:v',
    'libx264',
    '-bf',
    '2',
    base,
  ]);
  const src = 'turned.mp4';
  execFileSync(fixtures, ['-v', 'error', '-itsoffset', '2', '-display_rotation', '90', '-i', base, '-c', 'copy', path.join(dir, src)]);
  const meta = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=start_time', '-of', 'json', path.join(dir, src)]).toString());
  assert.equal(Number(meta.streams[0].start_time), 2);
  assert.deepEqual(await make(dir, src, { size: 540, format: 'h264' }, softwareH264()), [540, 960]);
  assert.deepEqual(await make(dir, src, { size: 720, format: 'prores' }, 'prores_ks'), [720, 1280]);
  assert.deepEqual(await make(dir, src, { size: 1080, format: 'dnxhr' }, 'dnxhd'), [1080, 1920]);
});

test('an anamorphic portrait stays within the portrait box without upscaling', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-size-'));
  const src = 'small.mp4';
  execFileSync(fixtures, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=480x800:rate=25:duration=0.12',
    '-vf',
    'setsar=4/3',
    '-c:v',
    'libx264',
    path.join(dir, src),
  ]);
  assert.deepEqual(await make(dir, src, { size: 720, format: 'h264' }, softwareH264()), [480, 800]);
});

// A camera Log clip is read from its code values as recorded (engine/src/yuv.rs `Planes::codes`), whatever range
// its file says. ffmpeg's conversion to an 8-bit H.264 proxy squeezed a full-range source into limited range and left
// the proxy untagged, so code 1000 came back from the proxy as 923 (#1811): its proxy keeps the source's range.
test('an H.264 proxy of a full-range clip keeps its range and its code values', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-range-'));
  const src = 'full.mp4';
  const lossless = ['-c:v', 'libx265', '-x265-params', 'lossless=1:log-level=0'];
  const code1000 = ['-vf', "format=yuv422p10le,geq=lum='1000':cb='512':cr='512'", '-color_range', 'pc'];
  execFileSync(fixtures, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=640x360:r=25:d=0.2', ...code1000, ...lossless, path.join(dir, src)]);
  const v = proxyVariant(dir, src, { size: 540, format: 'h264' });
  const source = await proxyProbe(v.source, v.sourceProbe, new AbortController().signal, true);
  assert.equal(source.fullRange, true);
  const to = path.join(dir, 'proxy.mp4');
  execFileSync('ffmpeg', proxyArgs(v.source, to, source.timeBase, softwareH264(), 540, source.fullRange));
  const range = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=color_range', '-of', 'csv=p=0', to]).toString().trim();
  assert.equal(range, 'pc');
  // the proxy's Y′ as stored, not converted on the way out
  const y = execFileSync('ffmpeg', ['-v', 'error', '-i', to, '-frames:v', '1', '-f', 'rawvideo', '-']);
  // code 1000 in 8 bits
  assert.ok(Math.abs(y[0]! - 250) <= 1, `Y′ ${y[0]}`);
  fs.rmSync(dir, { recursive: true, force: true });
});
