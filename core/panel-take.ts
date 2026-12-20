// A gesture on a panel as it is kept (docs/decisions/tool-panels.md). The host records two things on one clock: the input as it
// came, so the same take can be mapped again later, and the values the panel's code made of it, which become the keys. Pure.
import { MAX_RECORD_MS, MAX_RECORD_POINTS } from './tool-recording.ts';
import type { PerformanceInput } from './performance-keys.ts';

export type InputSample = { ms: number; x: number; y: number; shift: boolean; alt: boolean };
type Values = Record<string, number>;
export type PanelTake = { control: string; input: InputSample[]; values: { ms: number; v: Values }[]; limit: number };

export const beginPanelTake = (control: string, start: Values, recordMs: number): PanelTake => ({
  control,
  input: [],
  values: [{ ms: 0, v: start }],
  limit: Math.min(recordMs, MAX_RECORD_MS),
});

/** Adds the samples that came since the last event, in order and inside the element's length. Answers the last one taken. */
export function takeInput(t: PanelTake, samples: InputSample[]): InputSample | null {
  let taken: InputSample | null = null;
  for (const s of samples) {
    const last = t.input.at(-1);
    if (t.input.length >= MAX_RECORD_POINTS || s.ms > t.limit || (last ? s.ms <= last.ms : s.ms !== 0)) continue;
    t.input.push((taken = s));
  }
  return taken;
}
/** What the panel showed at the last sample. */
export function takeValues(t: PanelTake, v: Values) {
  const ms = t.input.at(-1)?.ms ?? 0;
  const last = t.values.at(-1)!;
  if (last.ms === ms) last.v = { ...last.v, ...v };
  else t.values.push({ ms, v: { ...last.v, ...v } });
}

const plain = (n: number) => +n.toFixed(6);
export const literal = (n: number) => `{${plain(n)}}`;

/** One parameter's values as performance_keys takes them, or the one value it kept the whole time. */
export function channelOf(t: PanelTake, name: string): { still: number } | { keys: PerformanceInput } {
  const values = t.values.map((p) => p.v[name]!);
  const low = plain(Math.min(...values));
  const high = plain(Math.max(...values));
  const end = t.input.at(-1)?.ms ?? 0;
  if (low === high || end === 0) return { still: values.at(-1)! };
  const at = (n: number) => Math.min(1, Math.max(0, (n - low) / (high - low)));
  const points: PerformanceInput['takes'][number]['points'] = t.values.map((p, k) => ({
    kind: k ? 'move' : 'down',
    ms: p.ms,
    x: at(values[k]!),
    y: 0,
  }));
  // the hand let go after the last move, or on it
  const last = t.values.at(-1)!;
  if (last.ms === end && points.length > 1) points.pop();
  points.push({ kind: 'up', ms: end, x: at(values.at(-1)!), y: 0 });
  return { keys: { takes: [{ from: 0, to: end, points }], channel: 'x', low, high } };
}
