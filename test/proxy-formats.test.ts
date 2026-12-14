import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from './slow-test.ts';
import { proxyProbe } from '../ops/references.ts';
import { proxyArgs, proxyVariant, writeVariant, readVariant, type Encoder } from '../ops/proxy-variants.ts';
import type { ProxySpec } from '../ops/proxy-work.ts';

async function make(dir: string, src: string, spec: ProxySpec, encoder: Encoder) {
  const v = proxyVariant(dir, src, spec);
  const signal = new AbortController().signal;
  const source = await proxyProbe(v.source, v.sourceProbe, signal, true);
  await writeVariant(v, signal, async (tmp) => {
    const args = proxyArgs(v.source, tmp, source.timeBase, encoder, spec.size);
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
  execFileSync('ffmpeg', [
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
  execFileSync('ffmpeg', ['-v', 'error', '-itsoffset', '2', '-display_rotation', '90', '-i', base, '-c', 'copy', path.join(dir, src)]);
  const meta = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=start_time', '-of', 'json', path.join(dir, src)]).toString());
  assert.equal(Number(meta.streams[0].start_time), 2);
  assert.deepEqual(await make(dir, src, { size: 540, format: 'h264' }, 'libx264'), [540, 960]);
  assert.deepEqual(await make(dir, src, { size: 720, format: 'prores' }, 'prores_ks'), [720, 1280]);
  assert.deepEqual(await make(dir, src, { size: 1080, format: 'dnxhr' }, 'dnxhd'), [1080, 1920]);
});

test('an anamorphic portrait stays within the portrait box without upscaling', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-size-'));
  const src = 'small.mp4';
  execFileSync('ffmpeg', [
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
  assert.deepEqual(await make(dir, src, { size: 720, format: 'h264' }, 'libx264'), [480, 800]);
});
