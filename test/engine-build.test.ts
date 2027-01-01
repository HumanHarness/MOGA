import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { blankHalves, installNode, nodeTarget, packed, unpacked } from '../scripts/engine-build.ts';

test('desktop packages select the pinned Node distribution for the target even on a Node 24 build host', (t) => {
  t.mock.property(process, 'version', 'v24.21.0');
  for (const [os, dist, ext] of [
    ['macos', 'darwin', 'tar.gz'],
    ['windows', 'win', 'zip'],
    ['linux', 'linux', 'tar.gz'],
  ]) {
    for (const [arch, alias] of [
      ['arm64', 'aarch64'],
      ['x64', 'x86_64'],
    ]) {
      const target = nodeTarget(os, arch);
      assert.equal(target.url, `https://nodejs.org/dist/v26.15.1/node-v26.15.1-${dist}-${arch}.${ext}`);
      assert.deepEqual(nodeTarget(os, alias), target);
    }
  }
  assert.throws(() => nodeTarget('macos', 'ia32'), /no engine/);
  assert.throws(() => nodeTarget('freebsd', 'x64'), /no engine/);
});

test('a bad Node download fails before anything is installed', async (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-node-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async () => new Response('damaged archive'));
  await assert.rejects(installNode(out, nodeTarget('macos', 'arm64')), /SHA-256 mismatch/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('a packed MOGA that exports only one of the two texts, or none, is told by its picture', () => {
  const dark = [0, 20, 20, 0];
  assert.deepEqual(blankHalves(Uint8Array.from([...dark, 255, 0, 0, 255]), 4), []);
  assert.deepEqual(blankHalves(Uint8Array.from([...dark, 255, 0, 0, 0]), 4), ['Chinese']);
  assert.deepEqual(blankHalves(Uint8Array.from(dark), 4), ['Latin', 'Chinese']);
  assert.throws(() => blankHalves(new Uint8Array(), 4), /no picture/);
});

test('what is packed comes out the same, compressed in many frames, and a missing folder is an error', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-packed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [from, to] = [path.join(dir, 'from'), path.join(dir, 'to')];
  fs.mkdirSync(path.join(from, 'bin', 'deep'), { recursive: true });
  fs.mkdirSync(to);
  const files = { 'bin/large': 300_000, 'bin/deep/small': 7, 'bin/empty': 0 };
  for (const [name, size] of Object.entries(files)) fs.writeFileSync(path.join(from, name), Buffer.from(Uint8Array.from({ length: size }, (_, i) => i * i)));
  // a file with a hole, which some tars store as a map and its data: the app reads whole files only (unpacking.rs)
  const holes = fs.openSync(path.join(from, 'bin/holes'), 'w');
  fs.writeSync(holes, 'end', 5_000_000);
  fs.closeSync(holes);
  const archive = await packed(from, ['bin'], 20_000);
  assert.ok(!zstdDecompressSync(archive).includes('GNUSparseFile'));
  await unpacked(archive, to);
  for (const name of [...Object.keys(files), 'bin/holes']) assert.ok(fs.readFileSync(path.join(from, name)).equals(fs.readFileSync(path.join(to, name))), name);
  // tar stops reading at the archive's end, whatever follows it; an archive cut short is still an error
  await unpacked(Buffer.concat([archive, zstdCompressSync(Buffer.alloc(4_000_000))]), to);
  await assert.rejects(unpacked(archive.subarray(0, archive.length - 9), to));
  await assert.rejects(unpacked(zstdCompressSync(zstdDecompressSync(archive).subarray(0, 100_000)), to), /tar ended/);
  await assert.rejects(packed(from, ['bin', 'gone'], 20_000), /tar ended/);
});
