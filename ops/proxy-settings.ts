// Device-local choices for this project. The native player reads a resolved copy
// under out/footage so the project document and cloud media remain unchanged.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { home } from './projects.ts';
import { memoryBudget, UI_GIB } from './memory.ts';
import { writeFileAtomic } from './write-atomic.ts';
import type { ProxyDemand, ProxySettings, ProxySize } from './proxy-work.ts';

const file = (dir: string) => path.join(home(), 'preview', createHash('sha256').update(path.resolve(dir)).digest('hex') + '.json');
const automatic: ProxySettings = { mode: 'auto', size: 'auto', format: 'h264' };
const sizes: ProxySize[] = [540, 720, 1080];

export function preferences(dir: string): ProxySettings {
  try {
    const p = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
    if (['original', 'auto', 'proxy'].includes(p.mode) && ['h264', 'prores', 'dnxhr'].includes(p.format) && (p.size === 'auto' || sizes.includes(p.size)))
      return { mode: p.mode, size: p.size, format: p.format };
  } catch {}
  return { ...automatic };
}

type Observation = { size: ProxySize; high: number; low: number; changed: number; last: number; before?: number; stopped?: boolean };
const sessions = new Map<string, Observation>();
const initial = (): Observation => ({ size: 720, high: 0, low: 0, changed: -Infinity, last: -Infinity });

/** One stream of five-second playback windows per active view. An overloaded
 * window can lower the shared size. A larger one needs headroom in every view. */
export function observe(s: Observation, d: ProxyDemand, now: number, headroom: boolean) {
  if (!d.playing || d.busy || now - s.last > 11000) s.high = s.low = 0;
  if (!d.playing || d.busy || d.decodeLateRate === undefined || (d.sampleSeconds ?? 0) < 5 || now - s.last < 4500 || s.stopped) return;
  s.last = now;
  const rate = d.decodeLateRate;
  const visible = d.clips.filter((c) => !c.at).length;
  const detail = Math.max(d.width ?? 0, d.height ?? 0) > (s.size * 16) / 9;
  s.high = rate > 0.02 ? s.high + 1 : 0;
  s.low = rate < 0.005 && detail && headroom && visible > 0 && visible * (d.fps ?? 30) <= 120 ? s.low + 1 : 0;
  if (s.high >= 2 && s.before !== undefined && rate >= s.before) {
    s.stopped = true;
    return;
  }
  if (now - s.changed < 60000) return;
  const step = s.high >= 2 ? -1 : s.low >= 6 ? 1 : 0;
  const size = sizes[sizes.indexOf(s.size) + step];
  if (step && size) {
    s.before = step < 0 ? rate : undefined;
    s.size = size;
    s.changed = now;
    s.high = s.low = 0;
  }
}

export function resolved(dir: string, p = preferences(dir)) {
  return { ...p, size: p.size === 'auto' ? (p.mode === 'auto' ? (sessions.get(dir)?.size ?? 720) : 720) : p.size };
}

function mirror(dir: string, p: ProxySettings) {
  const f = path.join(dir, 'out', 'footage', 'preview.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeFileAtomic(f, JSON.stringify(resolved(dir, p)));
}

export function savePreferences(dir: string, p: ProxySettings) {
  const f = file(dir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  sessions.delete(dir);
  mirror(dir, p);
  writeFileAtomic(f, JSON.stringify(p));
}

const views = new Map<string, { window: string; when: number }>();
export function adapt(dir: string, p: ProxySettings, d: ProxyDemand, now = Date.now()) {
  if (p.mode !== 'auto' || p.size !== 'auto') return resolved(dir, p).size;
  const s = sessions.get(dir) ?? initial();
  sessions.set(dir, s);
  const view = views.get(dir);
  if (view && view.window !== d.window && now - view.when < 10000 && !d.late) return s.size;
  if (view?.window !== d.window) s.high = s.low = 0;
  if (d.playing) views.set(dir, { window: d.window, when: now });
  const old = s.size;
  let room = false;
  if (d.decodeLateRate !== undefined && d.decodeLateRate < 0.005) {
    const st = fs.statfsSync(dir);
    room = memoryBudget() - UI_GIB >= 1 && os.freemem() > 2 ** 30 && st.bavail * st.bsize > 2 * 2 ** 30;
  }
  observe(s, d, now, room);
  if (old !== s.size) mirror(dir, p);
  return s.size;
}
