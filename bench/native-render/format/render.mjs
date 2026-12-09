// Frames out: N workers each paint every Nth frame from the same source; the main thread hands them to the
// encoder in order. A frame is a pure function of its number, so frames paint in any order on any core.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { Film } from './engine.mjs';
if (isMainThread) {
  const [file, out, threads = '4'] = process.argv.slice(2);
  const src = fs.readFileSync(file, 'utf8'),
    film = new Film(src),
    T = +threads;
  const ff = spawn(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${film.width}x${film.height}`,
      '-r',
      `${film.fps}`,
      '-i',
      '-',
      ...(out === 'null'
        ? ['-f', 'null', '-']
        : process.env.CODEC === 'videotoolbox'
          ? ['-c:v', 'h264_videotoolbox', '-b:v', '20M', '-pix_fmt', 'yuv420p', out]
          : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', out]),
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const ready = new Map();
  let next = 0,
    paint = 0;
  const t0 = performance.now();
  await new Promise((done) => {
    const flush = () => {
      while (ready.has(next)) {
        ff.stdin.write(ready.get(next));
        ready.delete(next++);
      }
      if (next === film.frames) done();
    };
    for (let k = 0; k < T; k++) {
      const w = new Worker(new URL(import.meta.url), { workerData: { src, k, T } });
      w.on('message', ({ f, buf, ms }) => {
        paint += ms;
        ready.set(f, Buffer.from(buf));
        flush();
      });
    }
  });
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  const ms = performance.now() - t0;
  console.log(
    JSON.stringify({
      frames: film.frames,
      fps: film.fps,
      threads: T,
      wallSeconds: +(ms / 1000).toFixed(2),
      msPerFramePainted: +(paint / film.frames).toFixed(1),
      secondsPerFilmSecond: +(ms / 1000 / (film.frames / film.fps)).toFixed(2),
      out,
    }),
  );
  process.exit(0);
} else {
  const { src, k, T } = workerData,
    film = new Film(src);
  for (let f = k; f < film.frames; f += T) {
    const t = performance.now();
    const px = film.rgba(f);
    const buf = px.buffer.slice(px.byteOffset, px.byteOffset + px.byteLength);
    parentPort.postMessage({ f, buf, ms: performance.now() - t }, [buf]);
  }
}
