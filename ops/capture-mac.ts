// The stage's frames painted by WebKit on a Mac, for baking the preview (ops/registry/bake.ts): native/moga-capture, a
// small program with a few WKWebViews in windows nobody sees, asked for a stretch of frames at a time and answering
// with their pixels. About twice as fast as the render's Chromium pages and PNGs on an M3, and painted by the same
// engine as the desktop Studio's preview. One runs per MOGA while baking, and ends after a minute without work.
//
// Found as moga-capture on the PATH (the app's engine carries it next to ffmpeg, scripts/engine-build.ts); run from
// source on a Mac with the Xcode command line tools, it is built from native/moga-capture/main.swift the first time.
// MOGA_CAPTURE=off leaves baking to the render's pages.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { holdPages } from './memory-lease.ts';

const SOURCE = path.resolve(import.meta.dirname, '..', 'native', 'moga-capture', 'main.swift');
const IDLE_MS = 60_000;
const DONE = 0xffff_fffe;
const FAILED = 0xffff_ffff;

/** The program to run, or null where there is none (not a Mac, turned off, or no compiler to build it). */
let found: string | null | undefined;
function program(): string | null {
  if (found !== undefined) return found;
  found = null;
  if (process.platform !== 'darwin' || process.env.MOGA_CAPTURE === 'off') return found;
  for (const d of (process.env.PATH ?? '').split(path.delimiter)) {
    const f = path.join(d, 'moga-capture');
    if (d && isFile(f)) return (found = f);
  }
  if (!fs.existsSync(SOURCE)) return found;
  const hash = crypto.createHash('sha1').update(fs.readFileSync(SOURCE)).digest('hex').slice(0, 12);
  // MOGA_CAPTURE_BUILD: where to keep it when os.tmpdir() is a folder of one process (the tests, test/home.ts).
  // In a folder of its own: WebKit keeps its caches in a folder of the temp dir named after the program, so a program
  // named moga-capture-<hash> run from elsewhere leaves a folder of that name in the temp dir, not a program.
  const dir = process.env.MOGA_CAPTURE_BUILD ?? path.join(os.tmpdir(), 'moga-capture-bin');
  const bin = path.join(dir, `moga-capture-${hash}`);
  if (isFile(bin)) return (found = bin);
  fs.mkdirSync(dir, { recursive: true });
  const r = spawnSync('swiftc', ['-O', '-swift-version', '5', SOURCE, '-o', `${bin}.part`], { stdio: 'ignore' });
  if (r.status !== 0) return found;
  fs.renameSync(`${bin}.part`, bin);
  return (found = bin);
}

let identity: string | undefined;
function backendIdentity(bin: string) {
  return (identity ??= [
    'webkit-rgba-v1',
    os.release(),
    crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex'),
    process.env.MOGA_CAPTURE_ZOOM,
  ].join(':'));
}
export function previewCaptureIdentity() {
  const bin = program();
  return bin ? backendIdentity(bin) : null;
}

function isFile(f: string) {
  try {
    return fs.statSync(f).isFile();
  } catch {
    return false;
  }
}

/** A view a performance core, as many as the memory pool holds (ops/memory-lease.ts, about 1.25 GB a view): WebKit draws
 * the SVG filters of motion blur and depth of field on the CPU, a core a view.
 * On an M3 (4 performance and 4 efficiency cores), 7 views baked 3 heavy seconds 10 % faster than 4, for 35 % more CPU
 * time and 0.7 GB more memory: the efficiency cores do the same work slower. */
function viewCount(): number {
  const p = Number(spawnSync('sysctl', ['-n', 'hw.perflevel0.physicalcpu'], { encoding: 'utf8' }).stdout);
  return Math.max(2, Math.min(8, p > 0 ? p : Math.floor(os.cpus().length / 2)));
}

type Asked = {
  /** A promise holds the next frames back until it settles (the encoder is behind). */
  onFrame: (n: number, w: number, h: number, px: Buffer) => void | Promise<unknown>;
  pending?: Promise<unknown>;
  resolve: () => void;
  reject: (e: Error) => void;
};

/** One running moga-capture: requests go one after another, answers come in the order asked. */
class Capture {
  private proc: ChildProcessWithoutNullStreams;
  private asked = new Map<number, Asked>();
  private id = 0;
  private chunks: Buffer[] = [];
  private have = 0;
  private head: { id: number; n: number; w: number; h: number; len: number } | null = null;
  private idle: NodeJS.Timeout | undefined;
  private held = false;
  dead = false;

  readonly identity: string;

  /** The views' memory, held from the pool while the program runs (MOGA_CAPTURE_VIEWS: as many as it says, unleased). */
  private lease: { n: number; release: () => void };

  constructor(bin: string) {
    this.identity = backendIdentity(bin);
    const set = Number(process.env.MOGA_CAPTURE_VIEWS);
    this.lease = set > 0 ? { n: set, release: () => {} } : holdPages('view', viewCount());
    this.proc = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, MOGA_CAPTURE_VIEWS: String(this.lease.n) } });
    this.proc.stderr.on('data', () => {});
    this.proc.stdin.on('error', () => {});
    this.proc.stdout.on('data', (d: Buffer) => this.heard(d));
    // it ended, or could not start (then 'exit' may never come): what was asked fails, and the seconds play live
    const ended = (e?: Error) => {
      this.dead = true;
      this.lease.release();
      for (const a of this.asked.values()) a.reject(new Error(e ? `moga-capture: ${e.message}` : 'moga-capture ended'));
      this.asked.clear();
    };
    this.proc.on('exit', () => ended());
    this.proc.on('error', (e) => ended(e));
  }
  private take(n: number): Buffer {
    const whole = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
    this.chunks = whole.length > n ? [whole.subarray(n)] : [];
    this.have -= n;
    return whole.subarray(0, n);
  }
  private heard(d?: Buffer) {
    if (d) {
      this.chunks.push(d);
      this.have += d.length;
    }
    while (!this.held) {
      if (!this.head) {
        if (this.have < 24) return;
        const b = this.take(24);
        if (b.toString('latin1', 0, 4) !== 'MOGF') return this.close();
        this.head = { id: b.readUInt32LE(4), n: b.readUInt32LE(8), w: b.readUInt32LE(12), h: b.readUInt32LE(16), len: b.readUInt32LE(20) };
      }
      if (this.have < this.head.len) return;
      const { id, n, w, h, len } = this.head;
      this.head = null;
      const body = Buffer.from(this.take(len));
      const a = this.asked.get(id);
      if (!a) continue;
      if (n === DONE) {
        this.asked.delete(id);
        a.resolve();
      } else if (n === FAILED) {
        this.asked.delete(id);
        a.reject(new Error(`moga-capture: ${body.toString('utf8')}`));
      } else {
        let wait: void | Promise<unknown>;
        try {
          wait = a.onFrame(n, w, h, body);
        } catch (e) {
          // the asker gave up on this stretch: the rest of its frames are passed over
          this.asked.delete(id);
          a.reject(e as Error);
          continue;
        }
        if (!wait) continue;
        this.held = true;
        this.proc.stdout.pause();
        a.pending = Promise.resolve(wait);
        void a.pending
          .catch((e: Error) => {
            // the asker gave up (its encoder stopped): the rest of its frames are passed over
            if (this.asked.get(id) !== a) return;
            this.asked.delete(id);
            a.reject(e);
          })
          .then(() => {
            this.held = false;
            this.proc.stdout.resume();
            this.heard();
          });
      }
    }
  }
  /** Paints `frames` of the stage at `url` and hands each one's pixels to onFrame, in order. */
  /** `fit`: the stage is laid out at the composition's size and scaled down whole to width × height. */
  /** `views`: paint with at most this many of its views (all by default). */
  frames(
    url: string,
    width: number,
    height: number,
    fit: boolean,
    frames: number[],
    views: number | undefined,
    onFrame: Asked['onFrame'],
    signal?: AbortSignal,
  ): Promise<void> {
    signal?.throwIfAborted();
    clearTimeout(this.idle);
    this.hold(true);
    const id = ++this.id;
    let request!: Asked;
    const done = new Promise<void>((resolve, reject) => {
      request = { onFrame, resolve, reject };
      this.asked.set(id, request);
    });
    const abort = () => {
      this.asked.get(id)?.reject(signal!.reason);
      this.asked.delete(id);
      if (!this.asked.size) this.close();
    };
    signal?.addEventListener('abort', abort, { once: true });
    this.proc.stdin.write(JSON.stringify({ id, url, width, height, fit, frames, ...(views ? { views } : {}) }) + '\n');
    return done.finally(async () => {
      // A stop can arrive during a cache write. Let its callback dispose its partial file before returning.
      await request.pending?.catch(() => {});
      signal?.removeEventListener('abort', abort);
      if (this.asked.size || this.dead) return;
      // idle, it keeps no MOGA running: a CLI that baked ends at once
      this.hold(false);
      this.idle = setTimeout(() => this.close(), IDLE_MS).unref();
    });
  }
  /** Whether the running program keeps this process alive (only while it works). */
  private hold(on: boolean) {
    for (const x of [this.proc, this.proc.stdin, this.proc.stdout, this.proc.stderr] as unknown as { ref(): void; unref(): void }[]) {
      if (on) x.ref();
      else x.unref();
    }
  }
  close() {
    this.dead = true;
    clearTimeout(this.idle);
    this.proc.stdin.end();
    this.proc.kill();
  }
}

let running: Capture | null = null;
/** The running moga-capture, started when there is none; null where none can run here. */
export function capture(): Capture | null {
  if (running && !running.dead) return running;
  const bin = program();
  if (!bin) return null;
  return (running = new Capture(bin));
}
/** No capture from here on in this MOGA (one that failed: the render's pages bake instead). */
export function stopCapture() {
  running?.close();
  running = null;
  found = null;
}
