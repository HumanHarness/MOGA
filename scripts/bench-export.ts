// Export speed: each composition rendered cold to each delivery format, several times, with the CPU and memory of
// everything rendering (node, Chromium, ffmpeg). Median of the runs.
//   node scripts/bench-export.ts [--runs=3] [--cases=mp4,webm-alpha,prores-alpha] [--comps=teaser] [--workers=3]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const runs = Number(arg('runs', '3'));
const comps = arg('comps', 'teaser,teaser-slash').split(',');
const workers = Number(arg('workers', '0')) || undefined;
const CASES: Record<string, Record<string, unknown>> = {
  mp4: {},
  'mp4-draft': { quality: 'draft' },
  'webm-alpha': { transparent: true, encode: { codec: 'vp9' } },
  'prores-alpha': { transparent: true, encode: { codec: 'prores' } },
  prores: { encode: { codec: 'prores' } },
  webm: { encode: { codec: 'vp9' } },
};
const cases = arg('cases', 'mp4,webm-alpha,prores-alpha').split(',');

function tree() {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='])
    .toString()
    .trim()
    .split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number));
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (mine.has(ppid) && !mine.has(pid)) {
        mine.add(pid);
        grew = true;
      }
  }
  let cpu = 0;
  for (const pid of mine)
    try {
      const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
      cpu += (+st[11] + +st[12] + +st[13] + +st[14]) / 100;
    } catch {}
  return {
    mine,
    rss: rows.filter(([p]) => mine.has(p)).reduce((s, r) => s + r[2], 0) / 1024,
    cpu,
  };
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const out: Record<
  string,
  {
    seconds: number;
    fps: number;
    peakMB: number;
    cpuSeconds: number;
    bytes: number;
  }
> = {};
for (const comp of comps)
  for (const name of cases) {
    const rs: {
      seconds: number;
      peak: number;
      cpu: number;
      frames: number;
      bytes: number;
    }[] = [];
    for (let i = 0; i < runs; i++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bx-'));
      fs.cpSync(path.join(REPO, 'examples/tobs'), dir, {
        recursive: true,
        filter: (s) => !s.includes(`${path.sep}out`),
      });
      const ctx = createContext(dir);
      let peak = 0;
      const timer = setInterval(() => (peak = Math.max(peak, tree().rss)), 200);
      const c0 = tree().cpu;
      const t0 = performance.now();
      const r: any = await registry.run(
        'render',
        {
          composition: comp,
          theme: 'light',
          ...CASES[name],
          ...(workers ? { workers } : {}),
        },
        ctx,
      );
      const seconds = (performance.now() - t0) / 1000;
      // the children (Chromium, ffmpeg) have exited and been reaped: their CPU is in this process's cutime/cstime
      const cpu = tree().cpu - c0;
      clearInterval(timer);
      const file = path.resolve(dir, r.out ?? r.files?.[0] ?? '');
      rs.push({
        seconds,
        peak,
        cpu,
        frames: r.frames,
        bytes: fs.existsSync(file) ? fs.statSync(file).size : 0,
      });
      await ctx.renderer.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
    const s = median(rs.map((r) => r.seconds));
    out[`${comp}.${name}`] = {
      seconds: +s.toFixed(2),
      fps: +(rs[0].frames / s).toFixed(1),
      peakMB: Math.round(median(rs.map((r) => r.peak))),
      cpuSeconds: +median(rs.map((r) => r.cpu)).toFixed(1),
      bytes: rs[0].bytes,
    };
    console.log(`${comp}.${name}`.padEnd(28), JSON.stringify(out[`${comp}.${name}`]), 'runs', rs.map((r) => r.seconds.toFixed(2)).join(' '));
  }
const f = arg('out', '');
if (f) fs.writeFileSync(f, JSON.stringify(out, null, 2));
process.exit(0);
