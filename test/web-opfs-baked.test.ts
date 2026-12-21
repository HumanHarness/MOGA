import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeWithFrameEviction } from '../web/src/opfs-baked.ts';

test('quota retries once, discarding only a bounded set of regenerable frames of this project', async () => {
  const deleted: string[] = [],
    discarded: string[] = [];
  const name = (n: number) => n.toString(16).padStart(32, '0') + '.rgba.z';
  const folder = 'home/.moga/projects/card';
  const pages = folder + '/out/baked/pages/';
  const dir = (prefix: string): unknown => ({
    getDirectoryHandle: async (part: string) => dir(prefix + part + '/'),
    async *[Symbol.asyncIterator]() {
      yield [name(1), { kind: 'directory' }];
      for (const file of ['original.mov', 'moga.json', 'history', ...Array.from({ length: 90 }, (_, i) => name(i + 2))]) yield [file, { kind: 'file' }];
    },
    removeEntry: async (file: string) => {
      deleted.push(prefix + file);
    },
  });
  const root = dir('') as FileSystemDirectoryHandle;
  const quota = new DOMException('full', 'QuotaExceededError');
  let tries = 0;
  const write = (path: string, failures: number, err: Error = quota) =>
    writeWithFrameEviction(
      root,
      folder,
      path,
      async () => {
        if (++tries <= failures) throw err;
      },
      (p) => p === pages + name(2),
      (p) => discarded.push(p),
    );
  assert.ok(await write(folder + '/moga.json', 1));
  assert.equal(tries, 2);
  assert.deepEqual(
    deleted,
    Array.from({ length: 8 }, (_, i) => pages + name(i + 3)),
  );
  assert.deepEqual(discarded, deleted);
  for (const path of ['history/log', 'media/clip.mov', 'nested/out/baked/pages/' + name(9), 'moga.json']) {
    tries = 0;
    await assert.rejects(write(folder + '/' + path, 2), { name: 'QuotaExceededError' });
    assert.equal(tries, 2);
  }
  tries = 0;
  assert.equal(await write(pages + name(3), 2), false);
  assert.equal(discarded.at(-1), pages + name(3));
  assert.ok(!deleted.slice(-8).includes(pages + name(3)));
  tries = 0;
  const count = deleted.length;
  await assert.rejects(write(folder + '/moga.json', 1, new Error('permission denied')), /permission denied/);
  assert.equal(deleted.length, count);
});
