// ffmpeg, which encoding and reading footage need beyond MOGA's npm packages. Installed
// with npm (`npx -y moga-studio mcp`), it may not be on the PATH yet; an error then says how to get it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { holdsPlace, reservePlace, tryFor, wantMemory, type Place } from './memory-ledger.ts';
import { holdMemory, needOf, nextTry, unanswered, waiting } from './memory-pool.ts';
import { pipeBeside, runBeside, type Program, type Ran } from './run-beside.ts';
import {
  spawn,
  spawnSync,
  type ChildProcess,
  type SpawnSyncOptions,
  type SpawnSyncOptionsWithBufferEncoding,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from 'node:child_process';
import os from 'node:os';
import { hasConsole, neverThrottled, onFastCores } from './power-throttling.ts';

// Proxy, waveform, clip still and speech jobs already budget their decoders.
// Scope that ownership to the job, even when independent calls overlap.
type Job = { active: boolean; busy: boolean; idle?: () => void };
const covered = new AsyncLocalStorage<Job>();
export async function withFfmpegBudget<T>(run: () => Promise<T>): Promise<T> {
  if (covered.getStore()?.active) return run();
  const job = { active: true, busy: false };
  try {
    return await covered.run(job, run);
  } finally {
    job.active = false;
  }
}

// Planning estimates based on the waveform and proxy allowances.
// sched: asked via memory
const PROBE_MIB = Math.round(0.1 * 1024);
const FFMPEG_MIB = 512;
const placeOf = (cmd: string) => (/ffprobe(\.exe)?$/i.test(cmd) ? 'ffprobe' : 'ffmpeg');
const costOf = (cmd: string) => (placeOf(cmd) === 'ffprobe' ? PROBE_MIB : FFMPEG_MIB);
/** The job's own place, room in the pool, or the device's one place past it (ops/memory-ledger.ts PLACES): a machine
 * whose pool is smaller than one ffmpeg, or short of free memory, still encodes and reads, one at a time. */
function tryReserve(cmd: string, past: Place = placeOf(cmd), waits = true): (() => void) | undefined {
  const job = covered.getStore();
  if (job?.active && !job.busy) {
    job.busy = true;
    return () => {
      job.busy = false;
      if (!job.active) job.idle?.();
    };
  }
  const cost = costOf(cmd);
  // refused both, the caller asks the other processes for as long as it waits (reserveSoon, reserveNow)
  const held = holdMemory(cost / 1024, { ask: false, now: !waits });
  // the next try finds the broker's answer
  if (held || unanswered()) return held;
  return reservePlace(past, cost);
}
const refused = (cmd: string) => new FfmpegMemoryError(cmd, 'Not enough memory to start media work. Try again after another job finishes.');
function reserve(cmd: string, past?: Place) {
  const release = tryReserve(cmd, past, false);
  if (!release) throw refused(cmd);
  return release;
}

/** How often a run that waits for memory asks again. The spread keeps two processes from asking in step. */
const askAgain = () => 50 + Math.random() * 100;
/** Waits for memory at most `ms`, or until stopped. */
async function reserveSoon(cmd: string, ms: number, signal?: AbortSignal, past?: Place): Promise<() => void> {
  const until = Date.now() + ms;
  const need = needOf(costOf(cmd) / 1024, past === 'background' ? 'later' : 'asked');
  const enough = waiting(need);
  try {
    for (;;) {
      await nextTry(Math.min(askAgain(), Math.max(1, until - Date.now())), signal);
      const release = tryFor(need, () => tryReserve(cmd, past));
      if (release) return release;
      if (Date.now() >= until) throw refused(cmd);
    }
  } finally {
    enough();
  }
}
/** A synchronous call holds up this thread, so it waits only for other processes, and not for long. */
const SYNC_WAIT_MS = 2000;
function reserveNow(cmd: string) {
  const until = Date.now() + SYNC_WAIT_MS;
  const need = needOf(costOf(cmd) / 1024);
  let enough: (() => void) | undefined;
  try {
    for (;;) {
      const release = tryFor(need, () => tryReserve(cmd, undefined, false));
      if (release) return release;
      if (holdsPlace(placeOf(cmd)) || Date.now() >= until) throw refused(cmd);
      enough ??= wantMemory(need);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, askAgain());
    }
  } finally {
    enough?.();
  }
}

/** One ffmpeg's memory for a job of several, one after another: an export keeps its encoder's until its sound is
 * written, so a film that is drawn is never thrown away for want of memory at the last step. What runs in `run`
 * uses it; given back while one still runs, it lasts until that one ends. It is held for minutes, so past the pool it
 * has a place of its own: a still or a sheet asked for meanwhile takes the other (#2408). */
export type FfmpegJob = { run<T>(work: () => T): T; release(): void };
export function holdFfmpeg(cmd: string): FfmpegJob {
  return ffmpegJob(reserve(cmd, 'export'));
}
/** holdFfmpeg, waiting for the memory. */
export async function holdFfmpegSoon(cmd: string, signal?: AbortSignal): Promise<FfmpegJob> {
  signal?.throwIfAborted();
  return ffmpegJob(tryReserve(cmd, 'export') ?? (await reserveSoon(cmd, STALL_MS, signal, 'export')));
}
function ffmpegJob(free: () => void): FfmpegJob {
  let held = true;
  const job: Job = {
    active: true,
    busy: false,
    idle() {
      if (held) free();
      held = false;
    },
  };
  return {
    run: (work) => covered.run(job, work),
    release() {
      job.active = false;
      if (!job.busy) job.idle!();
    },
  };
}

export function startFfmpeg<T extends ChildProcess>(cmd: string, start: () => T, release = reserve(cmd)): T {
  try {
    const child = start();
    child.once('close', release);
    return child;
  } catch (error) {
    release();
    throw error;
  }
}

export function ffmpegSync(cmd: string, args: string[], options: SpawnSyncOptionsWithStringEncoding): SpawnSyncReturns<string>;
export function ffmpegSync(cmd: string, args: string[], options?: SpawnSyncOptionsWithBufferEncoding): SpawnSyncReturns<Buffer<ArrayBuffer>>;
export function ffmpegSync(cmd: string, args: string[], options?: SpawnSyncOptions): SpawnSyncReturns<string | Buffer> {
  const release = reserveNow(cmd);
  try {
    return spawnSync(cmd, args, { windowsHide: true, ...options });
  } finally {
    release();
  }
}

/** Runs ffmpeg or ffprobe to its end beside this thread, once there is memory for it (at most `waitMs`), and answers how
 * it ended and all it said. runFfmpeg is for a run that can be stopped or can stall. */
export async function ffmpegBeside(cmd: string, args: string[], o: { waitMs?: number; signal?: AbortSignal } = {}): Promise<Ran> {
  const release = tryReserve(cmd) ?? (await reserveSoon(cmd, o.waitMs ?? STALL_MS, o.signal));
  try {
    return await runBeside(cmd, args, { signal: o.signal });
  } finally {
    release();
  }
}

/** ffmpegBeside with `from`'s output as its stdin (pipe:0): both to their ends (ops/run-beside.ts pipeBeside). */
export async function ffmpegPiped(from: Program, args: string[], signal?: AbortSignal): ReturnType<typeof pipeBeside> {
  const cmd = ffmpeg();
  const release = tryReserve(cmd) ?? (await reserveSoon(cmd, STALL_MS, signal));
  try {
    return await pipeBeside(from, { cmd, args }, { signal });
  } finally {
    release();
  }
}

/** The command that installs ffmpeg (with ffprobe) on each system. */
export const FFMPEG_INSTALL: Record<'darwin' | 'linux' | 'win32', string> = {
  darwin: 'brew install ffmpeg',
  linux: 'sudo apt install ffmpeg',
  win32: 'winget install ffmpeg',
};
const FFMPEG_HINT = `MOGA encodes video and reads footage with ffmpeg, which is not on the PATH. Install it (macOS: ${FFMPEG_INSTALL.darwin}; Debian/Ubuntu: ${FFMPEG_INSTALL.linux}; Windows: ${FFMPEG_INSTALL.win32}) and run again; the doctor operation (moga doctor) checks it.`;
let found = false; // once found it stays; missing, it is looked for again on the next call (installed meanwhile)

/** The ffmpeg to run; missing from the PATH, an error that says how to install it. */
export function ffmpeg(): string {
  found ||= !spawnSync('ffmpeg', ['-version'], { windowsHide: true, stdio: 'ignore' }).error;
  if (!found) throw new Error(FFMPEG_HINT);
  return 'ffmpeg';
}

/** Whether ffmpeg and ffprobe are on the PATH, with ffmpeg's version, and the command that installs them here. */
export async function ffmpegStatus(): Promise<{ ok: boolean; detail: string; install: string }> {
  const install = FFMPEG_INSTALL[process.platform as keyof typeof FFMPEG_INSTALL] ?? FFMPEG_INSTALL.linux;
  const v = await runBeside('ffmpeg', ['-version']);
  if (v.error) return { ok: false, detail: 'ffmpeg is not on the PATH', install };
  if ((await runBeside('ffprobe', ['-version'])).error) return { ok: false, detail: 'ffprobe is not on the PATH', install };
  found = true;
  return {
    ok: true,
    detail: v.stdout
      .toString()
      .split('\n')[0]
      .replace(/ Copyright.*/, ''),
    install,
  };
}

const encoders = new Map<string, Set<string>>();
/** The software H.264 encoder this ffmpeg was built with: libx264, or OpenH264 in one with no GPL part, as the Linux
 * app's is (scripts/linux-ffmpeg.sh). */
export function softwareH264(): 'libx264' | 'libopenh264' {
  const has = listEncoders();
  return !has.has('libx264') && has.has('libopenh264') ? 'libopenh264' : 'libx264';
}
/** The encoders `cmd` was built with, asked once; one that cannot say fails with its own words and is asked again. */
export function listEncoders(cmd = ffmpeg()): Set<string> {
  const known = encoders.get(cmd);
  if (known) return known;
  const r = spawnSync(cmd, ['-v', 'error', '-encoders'], { windowsHide: true, encoding: 'utf8' });
  if (r.error || r.status !== 0)
    throw new FfmpegError(cmd, `could not list its encoders: ${r.error?.message ?? (r.stderr.trim() || `exit ${r.status ?? r.signal}`)}`);
  const list = new Set(r.stdout.split(/\s+/));
  encoders.set(cmd, list);
  return list;
}

/** The largest picture OpenH264 takes, in pixels of whole 16×16 blocks: 4096×2304, in any shape. */
const OPENH264_PIXELS = 4096 * 2304;
/** Refuses a codec and size that no software encoder in `has` writes, before a frame is drawn for it. The engine says
 * the same of its own exports (engine/src/encode/ffmpeg.rs software). */
export function checkSoftware(codec: string, w: number, h: number, has = listEncoders()): void {
  if (codec === 'h265' && !has.has('libx265')) throw new Error('H.265 is written by the GPU here, and not for this film: export H.264');
  const blocks = (n: number) => Math.ceil(n / 16) * 16;
  if (codec === 'h264' && !has.has('libx264') && has.has('libopenh264') && blocks(w) * blocks(h) > OPENH264_PIXELS)
    throw new Error(`H.264 larger than 4096×2304 is written by the GPU here, and not for this film (${w}×${h}): export a smaller size`);
}

// ---- running ffmpeg or ffprobe in the background (proxies, the stills of video layers, decoded sound): a run that
// stops making progress is ended instead of holding its queue for ever, a stopped one is killed, and none outlives MOGA.
/** How long a run may go without a sign of progress (ffmpeg's progress lines, ffprobe's output) before it is ended. */
export const STALL_MS = 60_000;
/** The end of what a run said on stderr, kept for its error (a long run says a lot). */
const ERR_KEEP = 8 * 1024;
const live = new Set<ChildProcess>();
let exitHooked = false;
const killAll = () => {
  for (const p of live) p.kill('SIGKILL');
};

export class FfmpegError extends Error {
  readonly cmd: string;
  /** what it ended with by itself, when it did: it ran, and this is what it makes of its input */
  readonly exit?: number;
  constructor(cmd: string, message: string, exit?: number) {
    super(`${cmd}: ${message}`);
    this.cmd = cmd;
    if (exit !== undefined) this.exit = exit;
  }
}

export class FfmpegMemoryError extends FfmpegError {
  readonly code = 'media/memory';
  readonly args = {};
}

/** Runs `cmd` (ffmpeg's path, or 'ffprobe') with `args`; its stdout once it ends well. Fails with what it said when it
 * ends badly, when it shows no progress for `stallMs`, or with the signal's reason when stopped (it is killed). ffmpeg
 * is asked for progress lines (`-progress pipe:2`), so a long encode that is moving is never taken for a stalled one. */
export const runFfmpeg = (cmd: string, args: string[], o: RunOptions = {}): Promise<string> => runFfmpegBytes(cmd, args, o).then((b) => b.toString());

let placed: ((pid: number) => void) | undefined;
/** Has every ffmpeg this process starts from now on placed by `place` as it starts: the speech process keeps its
 * decoders off the efficiency cores as it keeps itself (ops/speech/priority.ts), which Windows does not pass on. */
export function placeChildren(place: (pid: number) => void): void {
  placed = place;
}

/** Hears once why Windows or Node would not take a background run off power throttling, or keep it to the performance cores (ops/log-store.ts logs it). */
export const throttled = { say: (_why: string) => {} };
let throttleSaid = false; // each child would be refused alike
/** Puts a background run below the Studio. On Windows that is below normal, off power throttling and on the performance
 * cores: it would wait for seconds in the queue of efficiency cores that other programs keep busy (#2396). */
function lower(pid: number): void {
  const { PRIORITY_LOW, PRIORITY_BELOW_NORMAL } = os.constants.priority;
  try {
    os.setPriority(pid, process.platform === 'win32' ? PRIORITY_BELOW_NORMAL : PRIORITY_LOW);
  } catch {
    // Priority changes may be denied, or the child has already exited.
  }
  const why = neverThrottled(pid) ?? onFastCores(pid);
  if (why && !throttleSaid) {
    throttleSaid = true;
    throttled.say(why);
  }
}

type RunOptions = {
  signal?: AbortSignal;
  stallMs?: number;
  /** how long it may wait for memory before it starts (`stallMs`) */
  waitMs?: number;
  firstFrameMs?: number;
  progress?: (frame: number) => void;
  background?: boolean;
  /** what it reads from its stdin (pipe:0) */
  input?: Uint8Array;
  /** hears each line of its log; a line it answers true for is its own, not part of a failure's message */
  log?: (line: string) => boolean;
};

/** runFfmpeg, its stdout as the bytes it wrote (a picture, samples). */
export async function runFfmpegBytes(cmd: string, args: string[], o: RunOptions = {}): Promise<Buffer<ArrayBuffer>> {
  const out: Buffer[] = [];
  for await (const d of streamFfmpeg(cmd, args, o)) out.push(d);
  return Buffer.concat(out);
}

/** How much of its stdout a stream holds that its reader has not taken yet before ffmpeg is made to wait. */
const HELD = 1 << 20;

/** runFfmpeg, its stdout as it comes: what has been written so far, never more than about HELD bytes ahead of the
 * reader, so a long output (a six-hour recording's samples) takes the same memory as a short one. While the reader
 * holds ffmpeg back it is not stalled; it fails as runFfmpegBytes does, after what it wrote, and a reader that stops
 * early kills it. */
export async function* streamFfmpeg(cmd: string, args: string[], o: RunOptions = {}): AsyncGenerator<Buffer> {
  if (!exitHooked) {
    exitHooked = true;
    process.once('exit', killAll);
  }
  o.signal?.throwIfAborted();
  const isProbe = /ffprobe(\.exe)?$/.test(cmd);
  const past = o.background ? 'background' : undefined;
  const release = tryReserve(cmd, past) ?? (await reserveSoon(cmd, o.waitMs ?? o.stallMs ?? STALL_MS, o.signal, past));
  const p = startFfmpeg(
    cmd,
    () =>
      spawn(cmd, isProbe ? args : ['-nostats', '-progress', 'pipe:2', ...args], {
        windowsHide: !(o.background && hasConsole()),
        stdio: [o.input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      }),
    release,
  );
  live.add(p);
  // it may stop reading once it has what it needs (one picture): how it ends says whether that went well
  p.stdin?.on('error', () => {}).end(o.input);
  if (o.background && p.pid) lower(p.pid);
  const queue: Buffer[] = [];
  let queued = 0;
  let err = '';
  let why: Error | null = null;
  let closed: Error | null | undefined; // undefined while it runs, then its failure or null
  let wake: (() => void) | null = null;
  const poke = () => {
    wake?.();
    wake = null;
  };
  const end = (e: Error) => {
    why ??= e;
    p.kill('SIGKILL');
  };
  // held back by its reader, ffmpeg cannot write and so cannot show progress: that time is the reader's, not a stall
  const timer = setTimeout(function stalled() {
    if (p.stdout!.isPaused()) timer.refresh();
    else end(new FfmpegError(cmd, `no progress for ${(o.stallMs ?? STALL_MS) / 1000} s, ended`));
  }, o.stallMs ?? STALL_MS);
  // A hardware driver can hang before it accepts the first frame. Only that startup
  // has a shorter deadline. A running encoder still gets the full stall window.
  const startup = o.firstFrameMs === undefined ? undefined : setTimeout(() => end(new FfmpegError(cmd, 'encoder did not start')), o.firstFrameMs);
  const moved = () => timer.refresh();
  const stop = () => end(o.signal!.reason ?? new Error('stopped'));
  o.signal?.addEventListener('abort', stop, { once: true });
  p.stdout!.on('data', (d: Buffer) => {
    queue.push(d);
    queued += d.length;
    if (queued >= HELD) p.stdout!.pause();
    moved();
    poke();
  });
  let partial = '';
  let lastFrame = -1;
  let lastTime = -Infinity;
  const line = (s: string) => {
    // A frozen encoder can keep printing identical progress reports.
    const frame = /^frame=\s*(\d+)/.exec(s);
    const time = /^out_time_us=(-?\d+)/.exec(s);
    if (frame && Number(frame[1]) > lastFrame) {
      moved();
      lastFrame = Number(frame[1]);
      if (lastFrame > 0) clearTimeout(startup);
      if (!why) {
        try {
          o.progress?.(lastFrame);
        } catch (error) {
          end(error instanceof Error ? error : new Error(String(error)));
        }
      }
    } else if (time && Number(time[1]) > lastTime) {
      moved();
      lastTime = Number(time[1]);
    } else if (s && !/^\w+=/.test(s) && !o.log?.(s)) err = (err + s + '\n').slice(-ERR_KEEP);
  };
  p.stderr!.setEncoding('utf8').on('data', (d: string) => {
    const lines = (partial + d).split(/\r?\n/);
    partial = lines.pop()!.slice(-ERR_KEEP);
    for (const s of lines) line(s);
  });
  // 'error' can report a failed kill while the child still owns the output. Only 'close' returns it.
  p.on('error', (e) => {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT' && (cmd === 'ffmpeg' || cmd === 'ffprobe');
    why ??= new FfmpegError(cmd, missing ? FFMPEG_HINT : e.message);
  });
  p.on('close', (code, sig) => {
    if (partial) line(partial);
    clearTimeout(timer);
    clearTimeout(startup);
    live.delete(p);
    o.signal?.removeEventListener('abort', stop);
    closed = why ?? (code !== 0 ? new FfmpegError(cmd, err.trim() || `exit ${code ?? sig}`, code ?? undefined) : null);
    poke();
  });
  try {
    if (p.pid) placed?.(p.pid);
    for (;;) {
      const d = queue.shift();
      if (d) {
        queued -= d.length;
        if (queued < HELD) p.stdout!.resume();
        yield d;
      } else if (closed !== undefined) break;
      else await new Promise<void>((r) => (wake = r));
    }
    if (closed) throw closed;
  } finally {
    // the reader stopped early (or failed): nobody reads the rest
    if (closed === undefined) {
      p.kill('SIGKILL');
      p.stdout!.destroy(); // held back, it would keep 'close' from coming
      await new Promise<void>((r) => (closed !== undefined ? r() : p.once('close', () => r())));
    }
  }
}
