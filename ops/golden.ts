// Golden frames (scene CI, ops/verify.ts ci): one per key frame and theme, kept as lossless WebP. Lossless WebP holds
// the same pixels as the PNG the stage paints at about half its size, so the goldens in a repository cost half as much;
// ffmpeg, which MOGA renders with anyway, writes and reads them. A project whose goldens are still PNG keeps them: a PNG
// golden is read as before, and only a golden written anew (update, or a frame that had none) is WebP.
import fs from 'node:fs';
import path from 'node:path';
import { ffmpegBeside, ffmpeg } from './ffmpeg.ts';
import { runBeside } from './run-beside.ts';

/** The golden for a frame the stage painted as `<name>.png`, in `dir`: the PNG one when the project still has it,
 * otherwise the WebP one (which may not exist yet). */
export function goldenPath(dir: string, frame: string): string {
  const png = path.join(dir, path.basename(frame));
  return fs.existsSync(png) ? png : png.replace(/\.png$/, '.webp');
}

/** Writes a painted frame (a PNG) as the golden at `to`: WebP losslessly, or the PNG itself when `to` is one. */
export async function writeGolden(frame: string, to: string): Promise<void> {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (!to.endsWith('.webp')) return fs.copyFileSync(frame, to);
  const r = await ffmpegBeside(ffmpeg(), ['-nostdin', '-v', 'error', '-y', '-i', frame, '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', to]);
  if (r.status === 0) return;
  const err = r.stderr.trim();
  if (!/Unknown encoder 'libwebp'/.test(err)) throw new Error(`golden ${to}: ffmpeg could not write it: ${err}`);
  // an ffmpeg built without libwebp (Homebrew's ffmpeg): libwebp's own encoder writes the same pixels
  const c = await runBeside('cwebp', ['-quiet', '-lossless', '-exact', '-z', '6', frame, '-o', to]);
  if (c.error || c.status !== 0)
    throw new Error(
      `golden ${to}: this ffmpeg has no libwebp encoder (Homebrew's ffmpeg is built without it) and cwebp ${c.error ? 'is not on the PATH' : `failed: ${c.stderr.trim()}`}. Install libwebp's tools (macOS: brew install webp; Debian/Ubuntu: sudo apt install webp) or an ffmpeg with libwebp, and run again.`,
    );
}

/** A golden's pixels as RGBA, or null when its size is not `width` × `height`. */
export async function readGolden(
  file: string,
  width: number,
  height: number,
  png: { read(b: Buffer): { width: number; height: number; data: Buffer } },
): Promise<Buffer | null> {
  if (file.endsWith('.png')) {
    const g = png.read(fs.readFileSync(file));
    return g.width === width && g.height === height ? g.data : null;
  }
  const r = await ffmpegBeside(ffmpeg(), ['-nostdin', '-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  if (r.status !== 0) throw new Error(`golden ${file}: ffmpeg could not read it: ${r.stderr.trim()}`);
  const probe = await ffmpegBeside('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]);
  const [w, h] = probe.stdout.toString().trim().split(',').map(Number);
  return w === width && h === height && r.stdout.length === width * height * 4 ? r.stdout : null;
}
