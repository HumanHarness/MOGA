// Recreate the two tiny input movies. Each sample carries its clip and ordinal in the top strip.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
for (const [clip, fps, timescale, count] of [
  ['slow', 4, 1024, 4],
  ['fast', 16, 16000, 12],
] as const) {
  const width = 96,
    height = 64;
  const pixels = Buffer.alloc(width * height * count);
  for (let frame = 0; frame < count; frame++) {
    const tag = frame + (clip === 'fast' ? 16 : 0);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        pixels[(frame * height + y) * width + x] =
          y < 8 && x < 40 ? ((tag >> Math.floor(x / 8)) & 1 ? 224 : 32) : clip === 'slow' ? 40 + frame * 20 : 128 + frame * 8;
      }
    }
  }
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-s',
      '96x64',
      '-r',
      String(fps),
      '-i',
      'pipe:0',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '0',
      '-video_track_timescale',
      String(timescale),
      path.join(import.meta.dirname, 'fixture/media', clip + '.mov'),
    ],
    { input: pixels },
  );
}
