// What a computer needs to export with MOGA and to preview in it (#2381): the same projects run on each computer, one
// JSON line a measurement, judged by limits fixed here before any was taken. docs/verification/device-requirements.md
// says how to run it and what a result may be called.
//   node scripts/bench-devices.ts make --out <dir>                  the projects; once, then copied to every computer
//   node scripts/bench-devices.ts run --projects <dir> --out <folder> --play <moga-play> --media <moga-media> --reference <dir> [--minutes 60]
//                                                                    every export and preview, then the table; stopped at any
//                                                                    time (Ctrl-C), it goes on where it was when run again
//   node scripts/bench-devices.ts export --projects <dir> --out <results.jsonl> [--runs 3] [--only cut-1080] [--moga "<command>"]
//   node scripts/bench-devices.ts preview --projects <dir> --out <results.jsonl> --play <moga-play> [--media <moga-media>] [--runs 3]
//   node scripts/bench-devices.ts studio --log <Studio log> --project cut-1080 --out <results.jsonl>
//   node scripts/bench-devices.ts watch --pid <the Studio's>,<its server's> --project cut-1080 --out <results.jsonl> [--seconds 60]
//   node scripts/bench-devices.ts report <results.jsonl>…           the evidence table, in Markdown
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FORMAT } from '../core/format-version.ts';
import { commit } from './baseline.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const windows = process.platform === 'win32' ? await import('./bench-windows.ts') : undefined;
const mac = process.platform === 'darwin' ? await import('./bench-mac.ts') : undefined;

/** What a run must reach. Changing one means measuring every computer again. */
export const LIMITS = {
  /** an export's frames against the reference export's, the worst one compared (dB): encoders differ, pictures must not */
  psnr: 32,
  /** how much of the system's swap may fill during a run (MiB): past it the computer is living on its disk */
  swap: 256,
  /** what the Studio may still hold once the project is closed, over what it held before it was opened (MiB) */
  kept: 200,
  /** the film's frames that must reach the screen while due */
  shown: 0.99,
  /** the clips' frames drawn at their own time */
  fresh: 0.99,
  /** a new frame on screen, at the 95th percentile, in film frames */
  gap: 1.5,
  /** a clip's frame after a jump, at the 90th percentile (ms) */
  seek: 200,
} as const;

type Kind = 'cut' | 'stack' | 'page';
const SIZES = { 1080: [1920, 1080], 2160: [3840, 2160] } as const;
const SECONDS = 20;
const FPS = 30;
const KINDS: Record<Kind, string> = {
  cut: 'simple, native: one H.264 clip after another, a title, sound',
  stack: 'heavy, native: four clips at once (H.264, HEVC 10-bit, ProRes 422), a blur, moving parts, a title, sound',
  page: 'web: one H.264 clip under an animated Html page, sound',
};
export const PROJECTS = (Object.keys(KINDS) as Kind[]).flatMap((kind) => ([1080, 2160] as const).map((size) => ({ name: `${kind}-${size}`, kind, size })));

export type Row = {
  what: 'export' | 'preview' | 'studio';
  project: string;
  run: string;
  machine: Machine;
  /** each limit it missed, in words; none: it passed */
  missed: string[];
  [k: string]: unknown;
};

// ---------- the computer

export type Machine = {
  model: string;
  os: string;
  cpu: string;
  cores: number;
  gpus: string[];
  ramGiB: number;
  unified: boolean;
  freeDiskGiB: number;
  build: string;
};
const said = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};
const powershell = (script: string) => said('powershell', ['-NoProfile', '-Command', script]);
const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function machine(at: string): Machine {
  const disk = fs.statfsSync(at);
  const base = {
    cpu: os.cpus()[0]?.model.trim() ?? 'unknown',
    cores: os.cpus().length,
    ramGiB: Math.round(os.totalmem() / 2 ** 30),
    freeDiskGiB: Math.round((disk.bavail * disk.bsize) / 2 ** 30),
    build: commit(),
  };
  if (process.platform === 'darwin') {
    const gpus = lines(said('system_profiler', ['SPDisplaysDataType'])).flatMap((l) => /^Chipset Model: (.+)/.exec(l)?.[1] ?? []);
    return { ...base, model: said('sysctl', ['-n', 'hw.model']), os: `macOS ${said('sw_vers', ['-productVersion'])}`, gpus, unified: process.arch === 'arm64' };
  }
  if (process.platform === 'win32')
    return {
      ...base,
      model: powershell('(Get-CimInstance Win32_ComputerSystem).Model'),
      os: powershell('$o = Get-CimInstance Win32_OperatingSystem; "$($o.Caption) $($o.Version)"'),
      gpus: lines(powershell('Get-CimInstance Win32_VideoController | ForEach-Object { "$($_.Name), driver $($_.DriverVersion)" }')),
      unified: false,
    };
  const release = /^PRETTY_NAME="?([^"\n]+)/m.exec(fs.readFileSync('/etc/os-release', 'utf8'))?.[1] ?? 'Linux';
  const nvidia = lines(said('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader']));
  const pci = lines(said('lspci', [])).filter((l) => /VGA|3D controller/.test(l));
  const dmi = '/sys/devices/virtual/dmi/id/product_name';
  return {
    ...base,
    model: fs.existsSync(dmi) ? fs.readFileSync(dmi, 'utf8').trim() : 'unknown',
    os: `${release}, kernel ${os.release()}`,
    gpus: [...nvidia, ...pci.filter((l) => !nvidia.length || !/NVIDIA/i.test(l)).map((l) => l.replace(/^\S+ [^:]+: /, ''))],
    unified: false,
  };
}

/** The system's swap in use, in MiB. */
function swapUsed(): number {
  if (process.platform === 'linux') {
    const of = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(fs.readFileSync('/proc/meminfo', 'utf8'))?.[1] ?? 0);
    return (of('SwapTotal') - of('SwapFree')) / 1024;
  }
  if (process.platform === 'darwin') return Number(/used = ([\d.]+)M/.exec(said('sysctl', ['-n', 'vm.swapusage']))?.[1] ?? NaN);
  return Number(powershell('(Get-CimInstance Win32_PageFileUsage | Measure-Object CurrentUsage -Sum).Sum') || NaN);
}

/** The memory processes and everything they started hold, each process counted once, in MiB. On Linux a page two of them
 * share counts in each, so it is never less than what they take. On macOS the GPU's memory is the computer's own and
 * counts too. */
function treeMiB(...roots: number[]): number {
  if (windows) {
    try {
      const mine = new Map(roots.flatMap((root) => [...windows.windowsTree(root)]));
      return [...mine.values()].reduce((sum, row) => sum + row.bytes, 0) / 2 ** 20;
    } catch {
      return 0; // it has just ended
    }
  }
  const rows = lines(said('ps', ['-A', '-o', 'pid=,ppid=,rss='])).map((l) => l.split(/\s+/).map(Number) as [number, number, number]);
  const mine = new Set(roots);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, parent] of rows)
      if (mine.has(parent) && !mine.has(pid)) {
        mine.add(pid);
        grew = true;
      }
  }
  if (mac) return [...mine].reduce((sum, pid) => sum + mac.footprint(pid), 0) / 2 ** 20;
  return rows.filter(([pid]) => mine.has(pid)).reduce((sum, r) => sum + r[2], 0) / 1024;
}

/** Ends a command and all it started. */
function end(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === 'win32') said('taskkill', ['/pid', `${child.pid}`, '/T', '/F']);
  else
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // it has just ended
    }
}

/** Asked to give the computer back (Ctrl-C, SIGTERM): the measurement under way is ended and never written down. */
class Stopped extends Error {}
const stop = { asked: false, running: undefined as ChildProcess | undefined };
function stopNow() {
  stop.asked = true;
  if (stop.running) end(stop.running);
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Runs a command to its end, with the most memory it held and how much the system's swap grew meanwhile. */
async function watched(cmd: string, args: string[], env: Record<string, string> = {}) {
  if (stop.asked) throw new Stopped();
  const swap = swapUsed();
  const began = performance.now();
  // a group of its own, so that all of it can be ended; Windows ends a tree by its root
  const child = spawn(cmd, args, { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  stop.running = child;
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (b) => (stdout += b));
  child.stderr.on('data', (b) => (stderr = (stderr + b).slice(-4000)));
  let peak = 0;
  const timer = setInterval(() => (peak = Math.max(peak, treeMiB(child.pid!))), 250);
  const code = await new Promise<number | null>((done, failed) => child.on('error', failed).on('close', done)).finally(() => {
    clearInterval(timer);
    stop.running = undefined;
  });
  if (stop.asked) throw new Stopped();
  return { code, stdout, stderr, seconds: (performance.now() - began) / 1000, peakMiB: Math.round(peak), swapMiB: Math.round(swapUsed() - swap) };
}

// ---------- the projects

const ff = (args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });

/** Footage that costs what a camera's does: detail that moves over the whole frame, with grain, at a camera's bitrate.
 * The bitrate is a limit, not only an average: x264 left to itself spent 40 Mbit on each of the first frames and next to
 * nothing on the rest, so the start of every clip was read at over 1 Gbps (#3203). */
export function clip(out: string, [w, h]: readonly [number, number], k: number, codec: 'h264' | 'hevc' | 'prores', seconds = SECONDS / 2) {
  const source = `testsrc2=size=${w}x${h}:rate=${FPS}`;
  const mbps = w > 2000 ? 60 : 20;
  const rate = ['-b:v', `${mbps}M`, '-maxrate', `${mbps}M`, '-bufsize', `${mbps}M`];
  const as = {
    h264: ['-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', ...rate, '-g', `${FPS}`],
    hevc: ['-pix_fmt', 'yuv420p10le', '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', ...rate, '-g', `${FPS}`, '-x265-params', 'log-level=error'],
    prores: ['-pix_fmt', 'yuv422p10le', '-c:v', 'prores_ks', '-profile:v', '2'],
  }[codec];
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
  ff([
    '-f',
    'lavfi',
    '-i',
    source,
    '-t',
    `${seconds}`,
    '-vf',
    `hue=h=${k * 80},noise=alls=12:allf=t,scale=out_color_matrix=bt709:out_range=tv`,
    ...as,
    ...tags,
    out,
  ]);
}

const PAGE = `<!doctype html>
<style>
  body { margin: 0; overflow: hidden; font: 700 5vw sans-serif; color: #fff }
  i { position: absolute; width: 6vw; height: 6vw; border-radius: 1vw; background: #ff5a3c; box-shadow: 0 0 3vw #ff5a3c }
  p { position: absolute; left: 6vw; bottom: 4vw; margin: 0; text-shadow: 0 .4vw 2vw #000 }
</style>
<p>0</p>
<script>
  const boxes = Array.from({ length: 24 }, () => document.body.appendChild(document.createElement('i')));
  moga.onFrame((t) => {
    boxes.forEach((b, k) => (b.style.transform = \`translate(\${47 + 40 * Math.sin(t + k)}vw, \${24 + 20 * Math.cos(t * 1.3 + k * 2)}vw) rotate(\${t * 60 + k * 15}deg)\`));
    document.querySelector('p').textContent = t.toFixed(2);
  });
</script>
`;

function source(kind: Kind, [w, h]: readonly [number, number]): string {
  const half = SECONDS / 2;
  const at = (x: number, y: number) => `x={${w * x}} y={${h * y}}`;
  const full = `${at(0.5, 0.5)} w={${w}} h={${h}}`;
  const span = (start: number) => `start={${start}} duration={${half}}`;
  const quarter = `w={${w / 2}} h={${h / 2}}`;
  const title = `<Text id="title" ${at(0.5, 0.85)} size={${h / 12}} color="#ffffff" text="MOGA 0123456789" />`;
  const body = {
    cut: `
    <Video id="first" src="media/a.mp4" ${full} start={0} duration={${half}} />
    <Video id="second" src="media/b.mp4" ${full} start={${half}} duration={${half}} />
    ${title}`,
    stack: [0, half]
      .map(
        (start, k) => `
    <Group id="part${k}">
      <Video id="a${k}" ${span(start)} src="media/a.mp4" ${at(0.25, 0.25)} ${quarter} />
      <Video id="b${k}" ${span(start)} src="media/hevc.mp4" ${at(0.75, 0.25)} ${quarter} blur={(t) => 4 + 4 * sin(t)} />
      <Video id="c${k}" ${span(start)} src="media/prores.mov" ${at(0.25, 0.75)} ${quarter} rotate={(t) => 4 * sin(t)} />
      <Video id="d${k}" ${span(start)} src="media/b.mp4" ${at(0.75, 0.75)} ${quarter} radius={${h / 20}} opacity={(t) => 0.8 + 0.2 * sin(t * 2)} />
    </Group>`,
      )
      .concat(`\n    ${title.replace('color=', `blur={(t) => 2 + 2 * sin(t * 3)} rotate={(t) => 2 * sin(t)} color=`)}`)
      .join(''),
    page: `
    <Video id="first" src="media/a.mp4" ${full} start={0} duration={${half}} />
    <Video id="second" src="media/b.mp4" ${full} start={${half}} duration={${half}} />
    <Html id="page" src="page.html" ${full} />`,
  }[kind];
  return `// ${KINDS[kind]}. Written by scripts/bench-devices.ts.
export default (
  <Composition id="film" width={${w}} height={${h}} fps={${FPS}} duration={${SECONDS}} background="#101014">${body}
    <Audio id="sound" src="media/sound.wav" />
  </Composition>
);
`;
}

/** What identifies the projects: results of two sets are never compared. */
function fingerprint(dir: string): string {
  const hash = createHash('sha256');
  for (const f of (fs.readdirSync(dir, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/')).sort()) {
    const file = path.join(dir, f);
    if (/(^|\/)(out|\.moga)(\/|$)/.test(f) || !fs.statSync(file).isFile()) continue;
    hash.update(f);
    const fd = fs.openSync(file, 'r');
    const piece = Buffer.alloc(1 << 20);
    for (let n; (n = fs.readSync(fd, piece)) > 0;) hash.update(piece.subarray(0, n));
    fs.closeSync(fd);
  }
  return hash.digest('hex').slice(0, 12);
}

function make(out: string) {
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty`);
  for (const size of [1080, 2160] as const) {
    const media = path.join(out, `.media-${size}`);
    fs.mkdirSync(media, { recursive: true });
    clip(path.join(media, 'a.mp4'), SIZES[size], 0, 'h264');
    clip(path.join(media, 'b.mp4'), SIZES[size], 1, 'h264');
    clip(path.join(media, 'hevc.mp4'), SIZES[size], 2, 'hevc');
    clip(path.join(media, 'prores.mov'), SIZES[size], 3, 'prores');
    // a beep each second over a low tone, so a hole in the sound or a moved one can be heard and measured
    ff(['-f', 'lavfi', '-i', `aevalsrc=0.05*sin(220*2*PI*t)+0.4*sin(880*2*PI*t)*lt(mod(t\\,1)\\,0.05):s=48000:d=${SECONDS}`, path.join(media, 'sound.wav')]);
    for (const p of PROJECTS.filter((p) => p.size === size)) {
      const dir = path.join(out, p.name);
      const film = source(p.kind, SIZES[size]);
      fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'media'));
      fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: p.name, lang: 'en', format: FORMAT }));
      fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
      // moga-play reads media beside the source, not from the project's folder
      fs.writeFileSync(path.join(dir, 'play.tsx'), film);
      if (p.kind === 'page') fs.writeFileSync(path.join(dir, 'page.html'), PAGE);
      for (const f of fs.readdirSync(media)) if (film.includes(`media/${f}`)) fs.copyFileSync(path.join(media, f), path.join(dir, 'media', f));
      console.log(`${p.name}: ${KINDS[p.kind]} (${fingerprint(dir)})`);
    }
    fs.rmSync(media, { recursive: true });
  }
}

// ---------- the measurements

type Common = {
  projects: string;
  only?: string[];
  runs: number;
  /** Whether the results have this run already, of this computer, build and set of projects. */
  has: (what: Row['what'], project: string, set: string, run: string) => boolean;
  add: (row: Row) => void;
};

const computer = (m: Machine) => [m.model, m.cpu, m.ramGiB, m.build].join('|');
/** The results so far of the computer `m`, in the file they are added to. A run is written down once: its first result
 * stands, so a bad one cannot be run again until it passes. */
export function results(file: string, m: Machine) {
  const id = (r: { what: string; project: string; set?: unknown; run: string }) => [r.what, r.project, r.set, r.run].join('|');
  const read = fs.existsSync(file) ? lines(fs.readFileSync(file, 'utf8')).map((l) => JSON.parse(l) as Row) : [];
  const done = new Set(read.filter((r) => computer(r.machine) === computer(m)).map(id));
  return {
    has: (what: Row['what'], project: string, set: string, run: string) => done.has(id({ what, project, set, run })),
    add(row: Row) {
      if (done.has(id(row))) return;
      done.add(id(row));
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`);
      console.log(`${row.what} ${row.project} ${row.run}: ${row.missed.length ? row.missed.join('; ') : 'passed'}`);
    },
  };
}

const SAMPLED = [0, 7, 149, 299, 300, 450, 599];

/** The worst PSNR of the frames compared, of an export against the reference one. */
async function against(video: string, reference: string): Promise<number> {
  const pick = SAMPLED.map((n) => `eq(n\\,${n})`).join('+');
  const chain = [0, 1].map((k) => `[${k}:v]select='${pick}',setpts=N,format=yuv420p[v${k}]`).join(';');
  const { stderr } = await new Promise<{ stderr: string }>((done, failed) =>
    execFile(
      'ffmpeg',
      ['-hide_banner', '-i', video, '-i', reference, '-lavfi', `${chain};[v0][v1]psnr`, '-fps_mode', 'passthrough', '-f', 'null', '-'],
      { maxBuffer: 1 << 24 },
      (e, _out, stderr) => (e ? failed(new Error(stderr.slice(-800))) : done({ stderr })),
    ),
  );
  const min = /PSNR .*min:(\S+)/.exec(stderr)?.[1];
  if (!min) throw new Error('ffmpeg compared no frames');
  return min === 'inf' ? 99 : Number(min);
}

type Exported = {
  code: number | null;
  frames?: number;
  seconds?: number;
  sound: boolean;
  psnr?: number;
  swapMiB: number;
};
export function judgeExport(r: Exported): string[] {
  const missed: string[] = [];
  if (r.code !== 0) missed.push('did not finish');
  if (r.frames !== SECONDS * FPS) missed.push(`${r.frames ?? 0} of ${SECONDS * FPS} frames`);
  if (Math.abs((r.seconds ?? 0) - SECONDS) > 0.1) missed.push(`${r.seconds ?? 0} s long, not ${SECONDS}`);
  if (!r.sound) missed.push('no sound');
  if (r.psnr === undefined) missed.push('not compared with a reference');
  else if (r.psnr < LIMITS.psnr) missed.push(`${r.psnr.toFixed(1)} dB from the reference`);
  if (!(r.swapMiB <= LIMITS.swap)) missed.push(`swap grew by ${r.swapMiB} MiB`);
  return missed;
}

function film(video: string) {
  const args = ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames:format=duration', '-of', 'json', video];
  const j = JSON.parse(execFileSync('ffprobe', args).toString()) as {
    streams: { codec_type: string; nb_read_frames?: string }[];
    format: { duration: string };
  };
  return {
    frames: Number(j.streams.find((s) => s.codec_type === 'video')?.nb_read_frames ?? 0),
    seconds: Number(j.format.duration),
    sound: j.streams.some((s) => s.codec_type === 'audio'),
  };
}

/** Exports each project cold (a fresh copy, an empty MOGA home), then warm, each `runs` times. */
async function exports(o: Common & { moga: string[]; reference?: string; keep?: string }) {
  for (const p of chosen(o.projects, o.only)) {
    const set = fingerprint(p.dir);
    for (let run = 0; run < o.runs; run++) {
      // a pair stopped after its cold export is run again whole, as the warm one needs it, and keeps the first cold result
      if (o.has('export', p.name, set, `warm ${run + 1}`)) continue;
      const work = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-devices-'));
      const project = path.join(work, 'project');
      fs.cpSync(p.dir, project, { recursive: true });
      try {
        for (const state of ['cold', 'warm']) {
          const out = path.join(project, 'out', `${state}.mp4`);
          const [cmd, ...before] = o.moga;
          const r = await watched(cmd!, [...before, 'render', 'film', '--project', project, '--out', out, '--json'], { MOGA_HOME: path.join(work, 'home') });
          // the build's fault, not the computer's: no result
          if (/this moga-gpu has no such renderer/.test(r.stderr)) throw new Error('this moga-gpu is built without CEF: build it with --features cef');
          const written = fs.existsSync(out) ? film(out) : { sound: false };
          const reference = o.reference && path.join(o.reference, `${p.name}.mp4`);
          const psnr = fs.existsSync(out) && reference && fs.existsSync(reference) ? await against(out, reference) : undefined;
          const got = { code: r.code, ...written, psnr, swapMiB: r.swapMiB };
          o.add({
            what: 'export',
            project: p.name,
            set,
            run: `${state} ${run + 1}`,
            machine: machine(work),
            ...got,
            took: +r.seconds.toFixed(1),
            realTime: +(SECONDS / r.seconds).toFixed(2),
            peakMiB: r.peakMiB,
            missed: judgeExport(got),
            ...(r.code ? { error: r.stderr.slice(-600) } : {}),
          });
          if (o.keep && !run && state === 'cold' && fs.existsSync(out)) {
            fs.mkdirSync(o.keep, { recursive: true });
            fs.copyFileSync(out, path.join(o.keep, `${p.name}.mp4`));
          }
        }
      } finally {
        fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  }
}

type Played = {
  frames: number;
  videoFresh: number;
  videoBehind: number;
  videoWaiting: number;
  clipFreshShare: number;
  pagesFresh: number;
  pagesStale: number;
  unpresented: number;
};
/** A play by moga-play. One that drew no frame, or none of its clips, measured nothing and is no result at all. */
export function judgePlay(r: Played & { swapMiB: number; seekMs?: number }): string[] {
  const film = r.videoFresh + r.videoBehind + r.videoWaiting;
  if (!r.frames || !film) throw new Error('no frame reached the screen: is the display awake and the window in view?');
  if (!r.videoFresh && !r.videoBehind) throw new Error('none of its clips was ever drawn: can this computer decode them?');
  const missed: string[] = [];
  const due = SECONDS * FPS;
  if (film < due * LIMITS.shown) missed.push(`${film} of ${due} frames shown`);
  if (r.clipFreshShare < LIMITS.fresh) missed.push(`${(100 * r.clipFreshShare).toFixed(1)}% of clip frames on time`);
  const pages = r.pagesFresh + r.pagesStale;
  if (pages && r.pagesFresh / pages < LIMITS.fresh) missed.push(`${((100 * r.pagesFresh) / pages).toFixed(1)}% of page frames on time`);
  if (r.unpresented) missed.push(`${r.unpresented} frames had no screen`);
  if (!(r.swapMiB <= LIMITS.swap)) missed.push(`swap grew by ${r.swapMiB} MiB`);
  if (r.seekMs !== undefined && r.seekMs > LIMITS.seek) missed.push(`a jump takes ${Math.round(r.seekMs)} ms`);
  return missed;
}

/** Plays each project once through, `runs` times, in the engine's player: the preview's drawing and decoding, in a
 * 1920×1080 window on this display, whatever the film's size. Its sound and its release are the Studio's to measure (`studio`). */
async function previews(o: Common & { play: string; media?: string }) {
  for (const p of chosen(o.projects, o.only)) {
    const set = fingerprint(p.dir);
    const left = Array.from({ length: o.runs }, (_, run) => `${run + 1}`).filter((run) => !o.has('preview', p.name, set, run));
    if (!left.length) continue;
    let seekMs: number | undefined;
    if (o.media) {
      const clips = fs.readdirSync(path.join(p.dir, 'media')).filter((f) => !f.endsWith('.wav'));
      const each = clips.map((f) => JSON.parse(execFileSync(o.media!, [path.join(p.dir, 'media', f), '--jumps', '40', '--fps', `${FPS}`]).toString()));
      seekMs = Math.max(...each.map((r) => r.decodeMs.p90 as number));
    }
    for (const run of left) {
      const args = ['--source', path.join(p.dir, 'play.tsx'), '--seconds', `${SECONDS}`, '--vsync', '--real-time', '--window-scale', `${1080 / p.size}`];
      if (p.kind === 'page') args.push('--outside', 'cef');
      const r = await watched(o.play, args);
      if (r.code !== 0) throw new Error(`moga-play: ${r.stderr}`);
      const got = JSON.parse(r.stdout) as Played & Record<string, unknown>;
      const { adapter, frameMsMedian, memoryPeak, steadiness } = got;
      o.add({
        what: 'preview',
        project: p.name,
        set,
        run,
        machine: machine(p.dir),
        adapter,
        frameMsMedian,
        memoryPeak,
        steadiness,
        shown: got.videoFresh + got.videoBehind + got.videoWaiting,
        clipFreshShare: got.clipFreshShare,
        pagesFresh: got.pagesFresh,
        pagesStale: got.pagesStale,
        seekMs,
        peakMiB: r.peakMiB,
        swapMiB: r.swapMiB,
        missed: judgePlay({ ...got, swapMiB: r.swapMiB, seekMs }),
      });
    }
  }
}

/** A play as the Studio logs it when it stops (studio/ext/moga-native/src/play_stats.rs). */
export function studioPlays(log: string) {
  const line =
    /stage play: (\d+) frames over ([\d.]+) s at ([\d.]+) fps .*?on screen every ([\d.]+)\/([\d.]+)\/([\d.]+) ms .*?, (\d+) skipped, (\d+) with a late page, sound moved (?:(\d+) times|\(no sound\))/g;
  return [...log.matchAll(line)].map((m) => {
    const [frames, seconds, fps, p50, p95, max, skipped, late] = m.slice(1, 9).map(Number) as [number, number, number, number, number, number, number, number];
    const sound = m[9] === undefined ? undefined : Number(m[9]);
    const missed: string[] = [];
    if (seconds < SECONDS - 1) missed.push(`played ${seconds} s of ${SECONDS}`);
    if (frames / (frames + skipped) < LIMITS.shown) missed.push(`${skipped} frames skipped`);
    const fresh = (frames - late) / frames;
    if (fresh < LIMITS.fresh) missed.push(`${(100 * fresh).toFixed(1)}% of page frames on time`);
    if (p95 > (LIMITS.gap * 1000) / fps) missed.push(`a new frame every ${p95} ms at p95`);
    if (sound === undefined) missed.push('no sound');
    else if (sound) missed.push(`sound moved ${sound} times`);
    return { frames, seconds, fps, gapMs: { p50, p95, max }, skipped, latePages: late, soundMoves: sound, missed };
  });
}

/** The Studio's memory while a person opens a project, plays it and closes it again: before, at most, and after. */
async function watch(o: { pids: number[]; project: string; seconds: number; add: (row: Row) => void }) {
  const swap = swapUsed();
  const held = () => treeMiB(...o.pids);
  const gone = () => o.pids.filter((pid) => !treeMiB(pid));
  if (gone().length) throw new Error(`no process ${gone().join(', ')}`);
  const before = held();
  console.log(`open ${o.project} now, play it to its end and close it: ${o.seconds} s`);
  let peak = before;
  for (const end = performance.now() + o.seconds * 1000; performance.now() < end; await wait(250)) peak = Math.max(peak, held());
  if (gone().length) throw new Error('the Studio or its server ended meanwhile');
  const after = held();
  const swapMiB = Math.round(swapUsed() - swap);
  const missed: string[] = [];
  if (after - before > LIMITS.kept) missed.push(`${Math.round(after - before)} MiB not given back`);
  if (!(swapMiB <= LIMITS.swap)) missed.push(`swap grew by ${swapMiB} MiB`);
  const machined = machine('.');
  o.add({
    what: 'studio',
    project: o.project,
    run: 'memory',
    machine: machined,
    beforeMiB: Math.round(before),
    peakMiB: Math.round(peak),
    afterMiB: Math.round(after),
    swapMiB,
    missed,
  });
}

function chosen(projects: string, only?: string[]) {
  const all = PROJECTS.map((p) => ({ ...p, dir: path.join(path.resolve(projects), p.name) }));
  for (const name of only ?? []) if (!all.some((p) => p.name === name)) throw new Error(`no project ${name}: ${all.map((p) => p.name).join(', ')}`);
  return all.filter((p) => !only || only.includes(p.name));
}

// ---------- the table

/** One line a computer, kind of work and project: its worst run stands for it, and one that failed fails it. */
export function report(rows: Row[]): string {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = [computer(r.machine), r.what, r.project, r.set].join('|');
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const worst = (g: Row[], k: string, pick: (...n: number[]) => number) => {
    const n = g.map((r) => r[k]).filter((v): v is number => typeof v === 'number');
    return n.length ? String(pick(...n)) : '';
  };
  const cell = (s: unknown) => String(s).replaceAll('|', '\\|');
  const out = [
    '| computer | RAM | GPU | build | work | project | runs | result | peak MiB | swap MiB | × real time |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const g of groups.values()) {
    const { machine: m, what, project } = g[0]!;
    const missed = [...new Set(g.flatMap((r) => r.missed))];
    // a single run is no evidence either way
    const result = missed.length ? `failed: ${missed.join('; ')}` : g.length < 3 ? 'too few runs' : 'passed';
    const cells = [
      `${m.model}, ${m.cpu}, ${m.os}`,
      `${m.ramGiB} GiB${m.unified ? ' unified' : ''}`,
      m.gpus.join('; '),
      m.build,
      what,
      project,
      g.length,
      result,
      worst(g, 'peakMiB', Math.max),
      worst(g, 'swapMiB', Math.max),
      worst(g, 'realTime', Math.min),
    ];
    out.push(`| ${cells.map(cell).join(' | ')} |`);
  }
  const done = new Set([...groups.values()].map((g) => `${g[0]!.what} ${g[0]!.project}`));
  const untested = PROJECTS.flatMap((p) => ['export', 'preview', 'studio'].map((w) => `${w} ${p.name}`)).filter((k) => !done.has(k));
  if (untested.length) out.push('', `Not tested on any computer: ${untested.join(', ')}.`);
  return out.join('\n');
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2);
  const flag = (k: string) => {
    const i = rest.indexOf(`--${k}`);
    return i < 0 ? undefined : rest[i + 1];
  };
  const need = (k: string) => flag(k) ?? usage(`--${k} is missing`);
  const usage = (why: string): never => {
    console.error(`${why}\nusage: node scripts/bench-devices.ts make|run|export|preview|studio|watch|report (see the top of the file)`);
    process.exit(2);
  };
  const file = () => (command === 'run' ? path.join(need('out'), 'results.jsonl') : need('out'));
  // `studio` and `watch` are played by hand and may be repeated: each is written down
  const add = (row: Row) => {
    fs.appendFileSync(file(), `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`);
    console.log(`${row.what} ${row.project} ${row.run}: ${row.missed.length ? row.missed.join('; ') : 'passed'}`);
  };
  const common = () => ({ projects: need('projects'), runs: Number(flag('runs') ?? 3), ...results(file(), machine('.')) });
  const exporting = (only = flag('only')?.split(',')) =>
    exports({
      ...common(),
      only,
      moga: flag('moga')?.split(' ') ?? [process.execPath, path.join(REPO, 'cli', 'moga.ts')],
      reference: flag('reference'),
      keep: flag('keep'),
    });
  const previewing = (only = flag('only')?.split(',')) => previews({ ...common(), only, play: path.resolve(need('play')), media: flag('media') });
  /** Runs `work` until it is done, Ctrl-C, or `--minutes` have passed. */
  const stoppable = async (work: () => Promise<void>) => {
    process.on('SIGINT', stopNow).on('SIGTERM', stopNow);
    const minutes = flag('minutes');
    if (minutes) setTimeout(stopNow, Number(minutes) * 60_000).unref();
    try {
      await work();
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
      console.log('stopped: nothing it started is running, and the same command goes on from here');
      process.exitCode = 130;
    }
  };
  if (command === 'make') make(path.resolve(need('out')));
  else if (command === 'export') await stoppable(() => exporting());
  else if (command === 'preview') await stoppable(() => previewing());
  else if (command === 'run') {
    for (const k of ['projects', 'play', 'media', 'reference']) need(k);
    fs.mkdirSync(need('out'), { recursive: true });
    // one that cannot be measured here (a clip it cannot decode, no display) is no result, and the others still run
    const unmeasured: string[] = [];
    await stoppable(async () => {
      for (const { name } of chosen(need('projects'), flag('only')?.split(',')))
        for (const [what, measure] of [
          ['export', exporting],
          ['preview', previewing],
        ] as const)
          await measure([name]).catch((e: unknown) => {
            if (e instanceof Stopped) throw e;
            unmeasured.push(`${what} ${name}: ${e instanceof Error ? e.message : e}`);
            console.error(`not measured: ${unmeasured.at(-1)}`);
          });
    });
    if (unmeasured.length) process.exitCode ||= 1;
    if (fs.existsSync(file())) {
      const rows = lines(fs.readFileSync(file(), 'utf8')).map((l) => JSON.parse(l) as Row);
      fs.writeFileSync(path.join(need('out'), 'report.md'), `${report(rows)}\n`);
      console.log(`${rows.length} results: ${path.join(need('out'), 'report.md')}. Next by hand: studio and watch.`);
    }
  } else if (command === 'studio') {
    const plays = studioPlays(fs.readFileSync(need('log'), 'utf8'));
    if (!plays.length) throw new Error('the log has no finished play: start the Studio with RUST_LOG=moga_native=info');
    plays.forEach((p, k) => add({ what: 'studio', project: need('project'), run: `${k + 1}`, machine: machine('.'), ...p }));
  } else if (command === 'watch')
    await watch({ pids: need('pid').split(',').map(Number), project: need('project'), seconds: Number(flag('seconds') ?? 60), add });
  else if (command === 'report') console.log(report(rest.flatMap((f) => lines(fs.readFileSync(f, 'utf8')).map((l) => JSON.parse(l) as Row))));
  else usage('say what to do');
}
