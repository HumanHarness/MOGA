// Encoding settings: final and draft as before, and each advanced setting reaching ffmpeg's arguments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeArgs } from '../ops/render.ts';

test('final and draft keep their x264 settings; advanced settings replace them one by one', () => {
  assert.deepEqual(encodeArgs(30, false), ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '60']);
  assert.deepEqual(encodeArgs(30, true), ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-g', '60']);
  assert.deepEqual(encodeArgs(30, false, { crf: 22, preset: 'slow', keyframe: 1 }), ['-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-g', '30']);
  const h265 = encodeArgs(60, false, { codec: 'h265', bitrate: 8000 });
  assert.deepEqual(h265.slice(0, 4), ['-c:v', 'libx265', '-preset', 'veryfast']);
  assert.deepEqual(h265.slice(4, 10), ['-b:v', '8000k', '-maxrate', '12000k', '-bufsize', '16000k']);
  assert.ok(!h265.includes('-crf'));
  assert.deepEqual(h265.slice(10, 12), ['-g', '120']);
  assert.ok(h265.includes('hvc1'));
});
