// What the monkey's project points at outside itself (test/monkey/elsewhere-ops.ts): a real video at one of two places
// on disk, made with ffmpeg (ffprobe reads it when it is linked).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Whether ffmpeg and ffprobe are on this computer. */
export const hasFfmpeg = (): boolean => ['ffmpeg', 'ffprobe'].every((t) => spawnSync(t, ['-version']).status === 0);

/** Two places for one video (it starts at the first) and the bytes of two videos, base64; none without ffmpeg. */
export function linkedVideos(): { dir: string; linked: string[]; videos: string[] } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-linked-'));
  if (!hasFfmpeg()) return { dir, linked: [], videos: [] };
  const make = (src: string, f: string) => {
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `${src}=size=64x40:rate=4:duration=4`,
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-g',
      '1',
      f,
    ]);
    return fs.readFileSync(f).toString('base64');
  };
  const linked = [path.join(dir, 'footage.mp4'), path.join(dir, 'moved', 'footage.mp4')];
  fs.mkdirSync(path.dirname(linked[1]!), { recursive: true });
  const videos = [make('testsrc', linked[0]!), make('smptebars', path.join(dir, 'other.mp4'))];
  fs.rmSync(path.join(dir, 'other.mp4'));
  return { dir, linked, videos };
}
