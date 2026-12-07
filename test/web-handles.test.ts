// The web engine's media files read from browser storage (web/src/node/handles.ts): once a file is backed by its
// OPFS handle its bytes leave memory, and every way the operations read it (whole, by range, its size, a copy, a move)
// still gives the file's bytes. A fake handle stands in for OPFS's sync access handle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { vol } from '../web/src/node/fs.ts';
import { backWith, backed, forget, type ByteSource } from '../web/src/node/handles.ts';

const fake = (bytes: Uint8Array) => {
  const h = {
    reads: 0,
    closed: false,
    getSize: () => bytes.length,
    read(into: Uint8Array, { at }: { at: number }) {
      h.reads++;
      const n = Math.max(0, Math.min(into.length, bytes.length - at));
      into.set(bytes.subarray(at, at + n));
      return n;
    },
    close() {
      h.closed = true;
    },
  };
  return h satisfies ByteSource;
};
const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
const P = '/moga/project';

function setUp(name: string) {
  const f = `${P}/media/${name}`;
  fs.mkdirSync(`${P}/media`, { recursive: true });
  fs.writeFileSync(f, Buffer.from(bytes));
  const mtime = fs.statSync(f).mtimeMs;
  const h = fake(bytes);
  backWith(vol, f, h);
  return { f, h, mtime };
}

test('a backed file keeps no bytes in memory, and reads whole, by range and by size as the file', () => {
  const { f, h, mtime } = setUp('clip.mp4');
  // memory holds an empty stand-in with the file's time
  assert.equal(vol.statSync(f).size, 0);
  assert.equal(fs.statSync(f).size, 5000);
  assert.equal(fs.statSync(f).mtimeMs, mtime);
  assert.ok(fs.existsSync(f));
  assert.deepEqual(fs.readdirSync(`${P}/media`), ['clip.mp4']);
  assert.deepEqual(new Uint8Array(fs.readFileSync(f) as Buffer), bytes);
  // as ops/media-ids.ts hashes and ops/cloud.ts sends a chunk: open, read a range at a position, close
  const fd = fs.openSync(f, 'r');
  const buf = Buffer.alloc(100);
  assert.equal(fs.readSync(fd, buf, 0, 100, 1234), 100);
  assert.deepEqual(new Uint8Array(buf), bytes.subarray(1234, 1334));
  // reads without a position go on from the last
  assert.equal(fs.readSync(fd, buf, { offset: 0, length: 10 }), 10);
  assert.equal(fs.readSync(fd, buf, { offset: 10, length: 10 }), 10);
  assert.deepEqual(new Uint8Array(buf.subarray(0, 20)), bytes.subarray(0, 20));
  assert.equal(fs.fstatSync(fd).size, 5000);
  fs.closeSync(fd);
  assert.ok(h.reads > 0 && !h.closed);
  forget(f);
  assert.ok(h.closed);
});

test('a copy carries the bytes; a move keeps the handle; a write or a removal lets it go', () => {
  const { f, h } = setUp('a.mp4');
  fs.copyFileSync(f, `${P}/media/copy.mp4`);
  assert.deepEqual(new Uint8Array(vol.readFileSync(`${P}/media/copy.mp4`) as Buffer), bytes);
  fs.cpSync(`${P}/media`, '/moga/other/media', { recursive: true });
  assert.deepEqual(new Uint8Array(vol.readFileSync('/moga/other/media/a.mp4') as Buffer), bytes);
  fs.renameSync(f, `${P}/media/b.mp4`);
  assert.ok(backed().includes(`${P}/media/b.mp4`) && !backed().includes(f));
  assert.equal(fs.statSync(`${P}/media/b.mp4`).size, 5000);
  // written anew: memory holds the new bytes, the handle is closed
  fs.writeFileSync(`${P}/media/b.mp4`, 'new');
  assert.ok(h.closed);
  assert.equal(fs.readFileSync(`${P}/media/b.mp4`, 'utf8'), 'new');
  const second = setUp('c.mp4');
  fs.rmSync(`${P}/media`, { recursive: true, force: true });
  assert.ok(second.h.closed);
  assert.deepEqual(backed(), []);
});

test('opened to write, a backed file lets its handle go and is written in memory', () => {
  const { f, h } = setUp('w.mp4');
  const fd = fs.openSync(f, 'w');
  fs.writeSync(fd, Buffer.from('xyz'));
  fs.closeSync(fd);
  assert.ok(h.closed);
  assert.equal(fs.readFileSync(f, 'utf8'), 'xyz');
});
