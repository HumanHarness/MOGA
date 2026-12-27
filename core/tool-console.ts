// FR6.3. A console owns one playback window. Retaking a track narrows the outputs before any inputs are opened.
import { controls, numericTarget, axisKey } from './tool-bindings.ts';
import { inlineControls, gesturePath, inlineTarget, preview, mappedTime, type PadTarget } from './tool-panel.ts';
import { axes, timed, clockPoint, clockTake, type Sources } from './tool-sources.ts';
import { takeFrom, nearestPoint, framePoints, keyIndices, MAX_RECORD_MS, MAX_RECORD_POINTS, type Sample } from './tool-recording.ts';
import { findElement } from './tsx-attr.ts';
import { metaOf } from './tsx-meta.ts';
import { formatOf, type TsxTree } from './tsx-tree.ts';
import { sourceOf, valueOf, type Stop } from './tsx-values.ts';
import { exactFps } from './rate.ts';

export type ConsoleTake = { id: string; points: Sample[] };
export type ConsoleEdit = { before: string; track?: string; takes: ConsoleTake[] };
type Output = { name: string; key: string; attr: string; element: string; tune: string; start: number; stops: Stop[]; frames?: number; hold: boolean };
export type Member = { id: string; title: string; at: PadTarget & { sources: Sources }; outputs: Output[] };
export type ConsolePlan = { title: string; start: number; recordMs: number; fps: number; members: Member[] };
const seconds = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0;
const idOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z][\w-]{0,47}$/.test(v);

// Presentation follows all the destinations, never just the first channel.
// A console stays together, including when an individual track is armed.
export function controlSections(path: string, tree: TsxTree) {
  const list = inlineControls(path, tree);
  const config = metaOf(tree).console;
  const ids = config && typeof config === 'object' && !Array.isArray(config) ? (config as Record<string, unknown>).controls : null;
  const declared = controls(tree);
  const groups = new Map<string, typeof list>();
  const members: typeof list = [];
  function owner(items: typeof list) {
    const layers = new Set<string>();
    for (const it of items) {
      if (it.at.binding?.owner !== undefined) {
        if (!it.at.binding.owner) return '';
        layers.add(it.at.binding.owner);
        continue;
      }
      const targets = it.at.binding ? Array.from(it.at.binding.tracks.values(), (t) => t.element) : [it.element];
      for (const name of new Set(targets)) {
        const found = findElement(tree, name);
        if ('why' in found) return '';
        if (found.el.tag === 'Layer') layers.add(found.el.id);
        else if (found.parent === 'Layer') layers.add(found.path.at(-2)!);
        else if (found.path.length >= 2) layers.add(found.path[1]!);
        else return '';
      }
    }
    return layers.size === 1 ? [...layers][0]! : '';
  }
  for (const it of list) {
    if (Array.isArray(ids) && ids.includes(declared[it.index]?.id)) {
      members.push(it);
      continue;
    }
    const key = owner([it]);
    const group = groups.get(key) ?? [];
    group.push(it);
    groups.set(key, group);
  }
  return {
    groups,
    independent: list.filter((it) => it.at.binding?.owner !== undefined),
    consoleMembers: members.filter((it) => it.at.binding?.owner !== undefined),
    consoleLayer: config === undefined ? null : owner(members),
  };
}

export function consolePlan(path: string, tree: TsxTree, track?: string): ConsolePlan {
  const config = metaOf(tree).console;
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('Declare meta.console with an ordered controls list');
  const { title, controls: ids, from = 0, to } = config as Record<string, unknown>;
  if (!Array.isArray(ids) || !ids.length || ids.length > 12 || new Set(ids).size !== ids.length || !ids.every(idOk))
    throw Error('Use 1–12 distinct control ids');
  if (!seconds(from) || (to !== undefined && (!seconds(to) || to <= from))) throw Error('Invalid console window');
  const format = formatOf(tree);
  if (!format || !(format.fps >= 1 && format.fps <= 120)) throw Error('Invalid frame rate');
  const fps = exactFps(format.fps);
  let start = from,
    end = to ?? format.duration;
  const list = controls(tree);
  const entries = ids.map((id) => {
    const index = list.findIndex((c) => c.id === id);
    const c = list[index],
      element = c?.element;
    if (!c || typeof element !== 'string' || list.some((v, i) => i !== index && v.id === id)) throw Error('Missing or ambiguous control ' + id);
    const at = inlineTarget(path, tree, element, index);
    if (!at) throw Error('Invalid control ' + id);
    start = Math.max(start, at.start);
    end = Math.min(end, at.start + (at.binding?.duration ?? at.recordMs / 1000));
    return { id, index, c, element, at };
  });
  const recordMs = Math.min(MAX_RECORD_MS, Math.floor((end - start) * 1000 + 1e-6));
  if (!(recordMs > 0)) throw Error('Console controls must overlap');
  const seen = new Set<string>();
  const members: Member[] = [];
  for (const { id, index, c, element, at: original } of entries) {
    const numeric = numericTarget(path, tree, element, index, c, start);
    const target = numeric ?? original;
    if (original.binding && !numeric) throw Error('Invalid value at the console start for ' + id);
    const outputs: Output[] = [];
    const sources: Sources = {};
    const routes = original.sources ?? ({ x: 'mouse', y: 'mouse' } as const);
    function add(o: Omit<Output, 'name'>, inputs: readonly ('x' | 'y')[]) {
      const name = o.element + '/' + o.attr;
      const uid = JSON.stringify([o.tune, o.attr]);
      if (seen.has(uid)) throw Error('Two controls target ' + name);
      seen.add(uid);
      if (track !== undefined && track !== name) return;
      outputs.push({ ...o, name });
      for (const input of inputs) if (routes[input]) sources[input] = routes[input];
    }
    if (target.binding) {
      for (const axis of target.axes) {
        const key = axisKey(axis);
        add({ ...target.binding.tracks.get(key)!, key }, [axis.input]);
      }
    } else {
      const found = findElement(tree, element);
      if ('why' in found || !target.camera) throw Error('Invalid camera ' + element);
      const names = target.orbit ? ['x', 'z', 'focusDistance'] : target.axes.map((a) => a.attr);
      for (const attr of names) {
        const old = valueOf(found.el.attrs[attr] ?? '', format.fps);
        const keyed = old.kind === 'keys' ? { stops: old.stops, ...(old.frames ? { frames: old.frames } : {}) } : { stops: [] };
        add(
          { element, attr, key: attr, tune: found.el.id, start, hold: false, ...keyed },
          target.orbit ? axes : [target.axes.find((a) => a.attr === attr)!.input],
        );
      }
    }
    if (outputs.length)
      members.push({
        id,
        title: typeof c.title === 'string' && c.title.trim() ? c.title.slice(0, 48) : id,
        at: { ...target, start, recordMs, sources },
        outputs,
      });
  }
  if (!members.length) throw Error('Unknown console track');
  return { title: typeof title === 'string' ? title.slice(0, 48) : '', start, recordMs, fps, members };
}

// Studio compares this with its open tree before opening devices. The server's before
// token guards the full source (including the existing keys) from then until Apply.
export function consoleLayout(plan: ConsolePlan) {
  return JSON.stringify([
    plan.start,
    plan.recordMs,
    plan.fps,
    plan.members.map(({ id, at, outputs }) => [id, at.axes, at.orbit, at.sources, at.binding?.home, outputs.map((o) => [o.name, o.tune, o.start])]),
  ]);
}

export const originOf = (m: Member): Sample => ({ ms: 0, x: m.at.binding?.home ?? 0.5, y: 0.5 });
export function consolePreview(plan: ConsolePlan, positions: Sample[]) {
  const targets: Record<string, Record<string, number>> = Object.create(null);
  plan.members.forEach((m, i) => {
    const pose = preview(m.at, positions[i]!);
    for (const o of m.outputs) (targets[o.tune] ??= {})[o.attr] = pose[o.key]!;
  });
  return targets;
}

export function consolePaths(plan: ConsolePlan, takes: ConsoleTake[]) {
  if (takes.length !== plan.members.length) throw Error('Provide one take per active control');
  const end = takes[0]?.points.at(-1)?.ms;
  if (!end || end > plan.recordMs) throw Error('Invalid take duration');
  return plan.members.map((m) => {
    const points = takes.find((t) => t.id === m.id)?.points;
    if (
      !points ||
      points.length < 2 ||
      points.length > MAX_RECORD_POINTS ||
      points[0]?.ms !== 0 ||
      points.at(-1)?.ms !== end ||
      points.some((p, i) => !Number.isInteger(p.ms) || (i > 0 && p.ms <= points[i - 1]!.ms) || ![p.x, p.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
    )
      throw Error('Use synchronized normalized points for ' + m.id);
    const path = gesturePath(m.at, points, true);
    return m.at.binding ? path : framePoints(path, plan.start, plan.fps);
  });
}

function outside(o: Output, endMs: number, k: Stop) {
  return k.at < o.start - 1e-6 || k.at > o.start + endMs / 1000 + 1e-6;
}

// Count using the same sampled endpoint, local clock and inclusive bounds as the write.
export function replacedKeys(plan: ConsolePlan, takes: ConsoleTake[]) {
  const paths = consolePaths(plan, takes);
  let count = 0;
  plan.members.forEach((m, i) => {
    for (const o of m.outputs) for (const stop of o.stops) if (!outside(o, paths[i]!.at(-1)!.ms, stop)) count++;
  });
  return count;
}

// Simplify each output independently. Even a stationary recorded channel can deliberately replace old motion.
export function consoleSets(plan: ConsolePlan, takes: ConsoleTake[]) {
  const paths = consolePaths(plan, takes);
  return plan.members.flatMap((m, i) => {
    const path = paths[i]!;
    const poses = path.map((p) => preview(m.at, p));
    return m.outputs.map((o) => {
      const values = poses.map((p) => ({ value: p[o.key]! }));
      if (values.some((p) => !Number.isFinite(p.value))) throw Error('Invalid output ' + o.name);
      const stops = o.stops.filter((k) => outside(o, path.at(-1)!.ms, k));
      for (const j of keyIndices(path, values)) {
        const at = mappedTime(o.start + path[j]!.ms / 1000);
        stops.push({ at, value: values[j]!.value, ...(o.hold ? { ease: 'hold' } : {}) });
      }
      stops.sort((a, b) => a.at - b.at);
      return { element: o.element, attr: o.attr, value: sourceOf({ kind: 'keys', numeric: true, stops, frames: o.frames }) };
    });
  });
}

// Each stage tick samples every active control with the same timestamp. Keep clock-driven
// samples between ticks so a skipped picture cannot erase a beat from the resulting keys.
export function captureConsole(plan: ConsolePlan, prepared: ConsoleTake[], initial: Sample[]) {
  const streams = plan.members.map((m, i) => {
    const s = m.at.sources;
    const clock = timed(s) ? prepared.find((t) => t.id === m.id)?.points : undefined;
    if (timed(s) && (!clock?.length || clock.at(-1)?.ms !== plan.recordMs)) throw Error('Console target changed');
    const at = (ms: number, p: Sample) => (clock ? { ...clockPoint(s, p, nearestPoint(clock, ms)), ms } : { ...p, ms });
    const raw = takeFrom(at(0, initial[i]!), plan.recordMs);
    return { id: m.id, s, at, raw, clock };
  });
  return {
    tick(ms: number, positions: Sample[], last = false) {
      return streams.map(({ at, raw }, i) => {
        const p = at(ms, positions[i]!);
        raw.sample(ms, p, last);
        return p;
      });
    },
    finish() {
      return streams.map(({ id, s, raw, clock }) => ({ id, points: clock && raw.points.length > 1 ? clockTake(s, clock, raw.points) : raw.points }));
    },
  };
}
