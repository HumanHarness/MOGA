// Encoding settings: final and draft as before, and each advanced setting reaching ffmpeg's arguments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeArgs, frameCrop, pixelFormat, scaleCrop, videoExt } from '../ops/encode.ts';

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

test('vp9 and prores: the codecs that keep alpha, in their own files', () => {
  const vp9 = encodeArgs(30, false, { codec: 'vp9', crf: 30 }, true);
  assert.deepEqual(vp9.slice(0, 2), ['-c:v', 'libvpx-vp9']);
  // a constant quality in libvpx needs the bitrate cap off
  assert.deepEqual(vp9.slice(vp9.indexOf('-crf'), vp9.indexOf('-crf') + 4), ['-crf', '30', '-b:v', '0']);
  assert.ok(vp9.includes('-auto-alt-ref'));
  // libvpx's speeds past good mode's last (5) are its realtime mode
  assert.equal(vp9[vp9.indexOf('-deadline') + 1], 'realtime');
  const slow = encodeArgs(30, false, { codec: 'vp9', preset: 'fast' });
  assert.deepEqual(slow.slice(slow.indexOf('-deadline'), slow.indexOf('-deadline') + 4), ['-deadline', 'good', '-cpu-used', '4']);
  assert.equal(pixelFormat('vp9', true), 'yuva420p');
  assert.equal(pixelFormat('vp9', false), 'yuv420p');
  const prores = encodeArgs(30, false, { codec: 'prores' }, true);
  assert.deepEqual(prores.slice(0, 4), ['-c:v', 'prores_aw', '-profile:v', '4']);
  assert.ok(!prores.includes('-crf'));
  assert.equal(pixelFormat('prores', true), 'yuva444p10le');
  assert.equal(encodeArgs(30, false, { codec: 'prores' })[3], '3');
  assert.equal(encodeArgs(30, true, { codec: 'prores' })[3], '1');
  assert.deepEqual([videoExt('h264'), videoExt('h265'), videoExt('vp9'), videoExt('prores')], ['mp4', 'mp4', 'webm', 'mov']);
});

test('a crop is cut to even sides inside the frame, at the render scale', () => {
  assert.deepEqual(scaleCrop({ x: 160, y: 140, w: 1600, h: 800 }, 1, 1920, 1080), { x: 160, y: 140, w: 1600, h: 800 });
  assert.deepEqual(scaleCrop({ x: 160, y: 140, w: 1600, h: 800 }, 0.5, 1920, 1080), { x: 80, y: 70, w: 800, h: 400 });
  // a box that runs off the frame keeps the part inside it
  assert.deepEqual(scaleCrop({ x: -101, y: 1000, w: 301, h: 200 }, 1, 1920, 1080), { x: 0, y: 1000, w: 200, h: 80 });
});

test('a whole frame that scales to an odd size is cut to even sides; an even one needs no crop', () => {
  assert.equal(frameCrop(1080, 1350, 1, undefined), undefined);
  assert.equal(frameCrop(1920, 1080, 0.5, undefined), undefined);
  assert.deepEqual(frameCrop(1080, 1350, 0.5, undefined), { x: 0, y: 0, w: 540, h: 674 });
  assert.deepEqual(frameCrop(1080, 1350, 0.1, undefined), { x: 0, y: 0, w: 108, h: 134 });
  // a crop asked for wins
  assert.deepEqual(frameCrop(1920, 1080, 0.5, { x: 160, y: 140, w: 1600, h: 800 }), { x: 80, y: 70, w: 800, h: 400 });
});

test('H.264 through OpenH264 keeps the quality asked for: a lower CRF holds a lower QP, a bitrate is a rate', () => {
  const at = (e: Parameters<typeof encodeArgs>[2]) => encodeArgs(30, false, e, false, 'libopenh264');
  const qp = (args: string[]) => {
    assert.equal(args[args.indexOf('-qmin') + 1], args[args.indexOf('-qmax') + 1]);
    return Number(args[args.indexOf('-qmax') + 1]);
  };
  assert.ok(qp(at({ crf: 14 })) < qp(at({ crf: 18 })) && qp(at({ crf: 18 })) < qp(at({ crf: 30 })));
  assert.ok(qp(at({ crf: 0 })) >= 1 && qp(at({ crf: 51 })) <= 51);
  // x264's own options are none of its
  assert.ok(!at({ crf: 18, preset: 'slow' }).some((a) => a === '-crf' || a === '-preset'));
  const rate = at({ bitrate: 8000 });
  assert.equal(rate[rate.indexOf('-b:v') + 1], '8000k');
  assert.ok(!rate.includes('-qmax'));
  // the other codecs have encoders of their own
  assert.deepEqual(encodeArgs(30, false, { codec: 'vp9' }, false, 'libopenh264'), encodeArgs(30, false, { codec: 'vp9' }));
});
