// What the monkey's project points at outside itself (test/monkey/elsewhere-ops.ts): a real video at one of two places
// on disk, made with ffmpeg (ffprobe reads it when it is linked), and a web page served from this process whose ink
// colour is the address's ?ink=, for add_site.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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

/** A page of a few colours, its ink the address's ?ink= (a hex colour without #). */
export async function sitePage(): Promise<{ url: string; close: () => void }> {
  const server = http.createServer((req, res) => {
    const ink = /^[0-9a-f]{6}$/.exec(new URL(req.url ?? '/', 'http://x').searchParams.get('ink') ?? '')?.[0] ?? '000000';
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html><head><title>Shop</title><style>
:root { --ink: #${ink}; --paper: #fafafa; }
@media (prefers-color-scheme: dark) { :root { --paper: #121212; } }
body { margin: 0; background: var(--paper); color: var(--ink); font: 16px sans-serif; }
h1 { margin: 40px; } button { margin: 0 40px; border-radius: 12px; background: var(--ink); color: var(--paper); }
</style></head><body><h1>Fresh every day</h1><button>Order now</button></body></html>`);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  server.unref();
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => server.close() };
}
