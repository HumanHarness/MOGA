import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { installNode, nodeTarget } from '../scripts/engine-build.ts';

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
      assert.equal(target.url, `https://nodejs.org/dist/v26.15.0/node-v26.15.0-${dist}-${arch}.${ext}`);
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
