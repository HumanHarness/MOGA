// The codec string a clip is decoded with in the page (ops/references.ts, runtime/footage.ts): H.264 and HEVC, as
// WebCodecs asks for them (RFC 6381), read from the file's avcC or hvcC record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codecOf } from '../ops/references.ts';

test('H.264 and HEVC records give the codec strings WebCodecs takes', () => {
  assert.equal(codecOf('h264', Buffer.from('0164002aff', 'hex')), 'avc1.64002a');
  // HEVC Main, level 4.1 (as x265 writes 1080p60): flags 0x60000000 written bit-reversed, then the constraint byte
  assert.equal(codecOf('hevc', Buffer.from('0101600000009000000000007bf000fcfdf8f800000f04', 'hex')), 'hvc1.1.6.L123.90');
});
