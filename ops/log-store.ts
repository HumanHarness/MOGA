// The event log kept on disk (FR11): one file of entries per day in the MOGA home (logs/moga-YYYY-MM-DD.jsonl), shared
// by every MOGA process on the machine (the server, the command line, each agent's tool server), kept 7 days and at most
// 50 MB. Read back by `logs`, and packed by `export_logs` into one file a person attaches to a bug report: the entries,
// the versions and the system, with the home folder taken out of every path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { home } from './projects.ts';
import { throttled } from './ffmpeg.ts';
import { addSink, log, recent, scope, select, type Entry, type Level } from '../core/log.ts';
import { calledFrom } from './hub-session.ts';

// the Hub counts its requests by the surface that made them (hub/usage.ts): the one this call came through
calledFrom.surface = () => scope().surface;
throttled.say = (why) => log('warn', 'ffmpeg.throttled', { data: { why } });

const KEEP_DAYS = 7;
const KEEP_BYTES = 50 * 1024 * 1024;
export const logsDir = () => path.join(home(), 'logs');
const day = (t: string) => t.slice(0, 10);
const fileOf = (d: string) => path.join(logsDir(), `moga-${d}.jsonl`);
const isLog = (f: string) => /^moga-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f);

/** Drops days older than a week, then the oldest days while the folder is over its size. */
export function prune(now = new Date()) {
  let files: string[];
  try {
    files = fs.readdirSync(logsDir()).filter(isLog).sort();
  } catch {
    return;
  }
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86400e3).toISOString().slice(0, 10);
  const sizes = files.map((f) => ({ f, size: fs.statSync(path.join(logsDir(), f)).size }));
  let total = sizes.reduce((a, b) => a + b.size, 0);
  for (const { f, size } of sizes)
    if (f.slice(5, 15) < cutoff || total > KEEP_BYTES) {
      fs.rmSync(path.join(logsDir(), f), { force: true });
      total -= size;
    }
}

/** Keeps every entry from `min` up in the day's file, from now on. Returns a function that stops it. */
export function keepLogOnDisk(min: Level = 'info') {
  try {
    fs.mkdirSync(logsDir(), { recursive: true });
    prune();
  } catch {
    return () => {};
  }
  // a line each, appended at once, so processes writing the same day do not cut into each other's lines
  return addSink((e) => fs.appendFileSync(fileOf(day(e.t)), JSON.stringify(e) + '\n'), min);
}

/** The entries on disk since a time, oldest first, with this process's own (debug ones too) merged in. */
export function readLog(since: string): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  const add = (e: Entry) => {
    const k = `${e.t}|${e.ev}|${e.call ?? ''}|${e.ref ?? ''}|${e.src ?? ''}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(e);
  };
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(logsDir())
      .filter((f) => isLog(f) && f.slice(5, 15) >= day(since))
      .sort();
  } catch {
    /* nothing kept yet */
  }
  for (const f of files)
    for (const line of fs.readFileSync(path.join(logsDir(), f), 'utf8').split('\n'))
      if (line)
        try {
          add(JSON.parse(line) as Entry);
        } catch {
          /* a line cut short when a process died */
        }
  for (const e of recent()) add(e);
  return out.filter((e) => e.t >= since).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

export type LogQuery = { hours?: number; level?: Level; ref?: string; limit?: number };
const sinceOf = (hours: number) => new Date(Date.now() - hours * 3600e3).toISOString();

/** The entries a query asks for, latest `limit` of them. */
export function queryLog({ hours = 24, level, ref, limit = 200 }: LogQuery = {}) {
  const all = select(readLog(sinceOf(hours)), { level, ref });
  return { total: all.length, entries: limit ? all.slice(-limit) : all };
}

/** Takes the home folder out of every string, so an exported log does not say whose computer it came from. */
export function scrubHome<T>(v: T, homeDir = os.homedir()): T {
  if (!homeDir || homeDir === '/') return v;
  const s = JSON.stringify(v);
  return JSON.parse(s.split(JSON.stringify(homeDir).slice(1, -1)).join('~')) as T;
}

/** Everything a bug report needs, as one object: the system, the versions, and the entries asked for. */
export function logBundle(q: LogQuery & { extra?: Entry[]; version?: string } = {}) {
  const { entries, total } = queryLog({ ...q, limit: 0 });
  const mine = q.extra?.length ? select(q.extra, { level: q.level, ref: q.ref, since: sinceOf(q.hours ?? 24) }) : [];
  const all = [...entries, ...mine].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  const g = globalThis as { process?: { version?: string; platform?: string; arch?: string } };
  return scrubHome({
    exportedAt: new Date().toISOString(),
    moga: q.version ?? null,
    system: { platform: g.process?.platform ?? null, arch: g.process?.arch ?? null, runtime: g.process?.version ?? null, os: safe(() => os.release()) },
    query: { hours: q.hours ?? 24, level: q.level ?? null, ref: q.ref ?? null },
    counts: { entries: all.length, errors: all.filter((e) => e.lvl === 'error').length, fromDisk: total, fromApp: mine.length },
    entries: all,
  });
}

function safe<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}
