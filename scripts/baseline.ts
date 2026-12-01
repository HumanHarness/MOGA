// The accepted performance numbers of each machine (bench/baseline.json), and what counts as getting worse.
// scripts/bench.ts (rendering, accuracy, scrubbing the stage) and scripts/native-check.ts (the desktop app on its own
// host) both measure against it, each under its own key.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const FILE = path.join(REPO, 'bench/baseline.json');
/** Times may grow by this much before it counts (machines are noisy); memory likewise. */
export const TIME_SLACK = 0.25;
export const MEM_SLACK = 0.25;

export type Metrics = Record<string, number>;
type Entry = { at: string; commit?: string; metrics: Metrics };

export const machine = () => `${os.platform()}-${os.arch()}-${(os.cpus()[0]?.model || 'cpu').replace(/\s+/g, ' ').trim()}-${os.cpus().length}c`;
export const commit = () => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO }).toString().trim();
  } catch {
    return '';
  }
};

const readAll = (): Record<string, Entry> => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {});
export const baselineOf = (key: string): Entry | undefined => readAll()[key];
export function accept(key: string, metrics: Metrics) {
  const all = readAll();
  all[key] = { at: new Date().toISOString(), commit: commit(), metrics };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(all, null, 2) + '\n');
}

/** Whether `now` is worse than `was` beyond the slack. Higher is worse, except frames per second. */
export function worse(k: string, now: number, was: number): boolean {
  if (k.endsWith('.fps')) return now < was * (1 - TIME_SLACK) && was - now > 3;
  if (k.startsWith('accuracy.')) return now > Math.max(was, 0.5) + 0.5;
  const slack = k.endsWith('MB') ? MEM_SLACK : TIME_SLACK;
  // small numbers jitter: a few milliseconds or points either way is not a change
  return now > was * (1 + slack) && now - was > (k.endsWith('ms') ? 4 : k.endsWith('%') ? 10 : 0.5);
}

export type Row = { metric: string; now: number; baseline: number | null; change: string; bad: boolean };
export function compare(results: Metrics, base: Metrics | undefined): Row[] {
  return Object.entries(results).map(([k, now]) => {
    const was = base?.[k];
    return {
      metric: k,
      now,
      baseline: was ?? null,
      change: was ? `${now >= was ? '+' : ''}${(((now - was) / was) * 100).toFixed(0)}%` : '',
      bad: was !== undefined && worse(k, now, was),
    };
  });
}

const pad = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - s.length));
export function print(rows: Row[]) {
  for (const r of rows)
    console.log(
      `${r.bad ? '✗' : '✓'} ${pad(r.metric, 34)} ${pad(String(r.now), 9)} ${r.baseline !== null ? `was ${pad(String(r.baseline), 9)} ${r.change}` : ''}`,
    );
}
