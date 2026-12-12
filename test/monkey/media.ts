// The monkey's media for a render (test/monkey-pixels.test.ts and the render tests that replay a seed): two videos and
// two pictures made with ffmpeg, in a new folder the caller removes.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Media } from './project.ts';

export function monkeyMedia(): { dir: string; files: Media } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-media-'));
  const ffmpeg = (out: string, ...args: string[]) => {
    execFileSync('ffmpeg', ['-loglevel', 'error', ...args, path.join(dir, out)]);
    return path.join(dir, out);
  };
  // Every source frame of a video differs (a frame counter over a test pattern), each a key frame so any `in` decodes
  // exactly; the two videos and the two pictures are different patterns.
  const video = (src: string, out: string) =>
    ffmpeg(out, '-f', 'lavfi', '-i', `${src}=size=64x40:rate=4:duration=8`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '1');
  const picture = (src: string, out: string) => ffmpeg(out, '-f', 'lavfi', '-i', `${src}=size=48x32`, '-frames:v', '1');
  return {
    dir,
    files: {
      'clip.mp4': video('testsrc2', 'clip.mp4'),
      'clip2.mp4': video('testsrc', 'clip2.mp4'),
      'pic.png': picture('smptebars', 'pic.png'),
      'pic2.png': picture('rgbtestsrc', 'pic2.png'),
    },
  };
}
