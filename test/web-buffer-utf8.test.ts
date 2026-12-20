// The tab's Buffer reads and writes UTF-8 with the browser's TextDecoder and TextEncoder (web/src/node/buffer-utf8.ts),
// in place of the buffer polyfill's code point loop: the text it gives and the bytes it makes are Node's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer as Polyfill } from 'buffer';
import '../web/src/node/buffer-utf8.ts';

const TEXTS = ['', 'moga', '大合成 🎬 ok', '\uFEFFwith a byte order mark', 'a'.repeat(70_000) + 'é'];

test('UTF-8 text in and out is what Node gives, a byte order mark kept', () => {
  for (const text of TEXTS) {
    const bytes = Polyfill.from(text);
    assert.deepEqual([...bytes], [...Buffer.from(text, 'utf8')], `bytes of ${text.slice(0, 20)}`);
    assert.deepEqual([...Polyfill.from(text, 'utf-8')], [...Buffer.from(text)]);
    assert.equal(bytes.toString(), text);
    assert.equal(bytes.toString('utf8'), Buffer.from(text).toString('utf8'));
  }
});

test('a slice reads as Node reads it, out-of-range bounds clamped, crossed ones empty', () => {
  const text = 'héllo 世界';
  const p = Polyfill.from(text);
  const n = Buffer.from(text);
  for (const [s, e] of [
    [0, 3],
    [1, 2],
    [2, 100],
    [-5, 4],
    [5, 2],
    [undefined, 6],
  ] as [number | undefined, number | undefined][])
    assert.equal(p.toString('utf8', s, e), n.toString('utf8', s, e), `${s}..${e}`);
});

test('bytes that are not UTF-8 read with replacement characters, and other encodings are the polyfill own', () => {
  const bad = Polyfill.from([0x61, 0xff, 0x62, 0xe4, 0xb8]);
  assert.equal(bad.toString(), Buffer.from([0x61, 0xff, 0x62, 0xe4, 0xb8]).toString());
  const p = Polyfill.from('moga 大');
  assert.equal(p.toString('hex'), Buffer.from('moga 大').toString('hex'));
  assert.equal(p.toString('base64'), Buffer.from('moga 大').toString('base64'));
  assert.deepEqual([...Polyfill.from('bW9nYQ==', 'base64')], [...Buffer.from('bW9nYQ==', 'base64')]);
  assert.deepEqual([...Polyfill.from([1, 2, 3])], [1, 2, 3]);
  const ab = new Uint8Array([9, 8, 7, 6]).buffer;
  assert.deepEqual([...Polyfill.from(ab, 1, 2)], [8, 7]);
});
