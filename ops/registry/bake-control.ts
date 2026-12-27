import { fitStops } from '../../core/fit-keys.ts';
import { coded } from '../../core/error-code.ts';
import { recordingSource } from '../../core/performance-keys.ts';
import { inlineTarget, mappedTime } from '../../core/tool-panel.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { isWired, type TsxTree } from '../../core/tsx-tree.ts';
import type { Stop } from '../../core/tsx-values.ts';
import { controlTracks, expressionTracks, type ControlTrack } from '../tsx-compile.ts';
import { prepareTsxAttrs, readTsx } from '../tsx-nodes.ts';
import { createHash } from 'node:crypto';

/** How keys are made: exact holds by default, every active frame, or a fit within each attribute's absolute tolerance. */
type Options = { before?: string; perFrame?: boolean; tolerances?: Record<string, number> };

/** One target of a preview. `why` says why a fit fell back to exact holds: too long to fit, or it missed its tolerance. */
export type BakeTarget = {
  element: string;
  attr: string;
  keys: number;
  sampled: number;
  first: number;
  offset: number;
  maxError: number;
  worstFrame: number;
  fallback: boolean;
  why?: 'long' | 'missed';
};

// A hold extends until the next change. Drop repeated samples without turning a step into a ramp.
function holds({ values, offset }: ControlTrack, fps: number, perFrame: boolean) {
  const stops: Stop[] = [];
  for (const [i, value] of values.entries()) {
    if (perFrame || !i || value !== values[i - 1]) stops.push({ at: mappedTime(offset + i / fps), value, ease: 'hold' });
  }
  return stops;
}

// Split at rests and turns so the fit cannot move a landing or a peak. Keep single-frame steps as holds.
function fitted({ values, offset }: ControlTrack, fps: number, tolerance: number) {
  const stops: Stop[] = [];
  const add = (i: number, ease: Stop['ease']) => {
    stops.push({ at: mappedTime(offset + i / fps), value: values[i], ease });
  };
  for (let i = 0; i < values.length - 1;) {
    const first = i;
    const direction = Math.sign(values[i + 1] - values[i]);
    i++;
    if (!direction) continue;
    while (i + 1 < values.length && Math.sign(values[i + 1] - values[i]) === direction) i++;
    if (i === first + 1) {
      if (!stops.length) add(0, 'hold');
      add(i, 'hold');
      continue;
    }
    if (!stops.length || stops.at(-1)!.at !== mappedTime(offset + first / fps)) add(first, 'hold');
    const run = values.slice(first, i + 1).map((v, k) => ({ t: k / fps, v }));
    const fit = fitStops(run, 0, run.length - 1, (t) => values[first + Math.round(t * fps)], fps, { tolerance, smooth: false });
    for (let k = 1; k < fit.kept.length; k++) add(first + fit.kept[k], fit.stops[k].ease as number[]);
  }
  return stops;
}

/** The node a compiler path names, qualified with the composition id, when keys written there play on its clock. */
function destination(tree: TsxTree, element: string, attr: string) {
  const root = tree.root[0]!;
  // Compiler paths omit the composition id. Qualify them before looking up repeated node ids.
  const full = root.id + '/' + element;
  const found = findElement(tree, full);
  if ('why' in found || found.path.slice(1).join('/') !== element || !Object.hasOwn(found.el.attrs, attr))
    throw coded('bake/missing', { element, attr }, 'Missing or ambiguous control destination');
  const parent = root.children.find((e) => e.id === found.path[1]);
  if (
    !parent ||
    !(found.path.length === 2 || (found.path.length === 3 && isWired(parent.tag, found.el) && found.el.attrs.start === undefined)) ||
    [parent, found.el].some((e) => ['time', 'fps', 'speed', 'offset'].some((k) => e.attrs[k] !== undefined))
  )
    throw coded('bake/clock', { element }, 'Cannot bake on a remapped clock');
  return { full, key: JSON.stringify([found.path, attr]) };
}

type Sampled = Awaited<ReturnType<typeof controlTracks>>;

async function plan(dir: string, file: string, text: string, tree: TsxTree, sampled: Sampled, before: string, options: Options) {
  const { tolerances = {}, perFrame = false } = options;
  const { fps, tracks } = sampled;
  if (options.before !== undefined && options.before !== before) throw coded('bake/changed', {}, 'Bake target changed since its preview');
  if (!tracks.length) throw coded('bake/none', {}, 'No linked expressions to bake');
  for (const key of Object.keys(tolerances)) if (!tracks.some((t) => t.attr === key)) throw Error('No linked attribute ' + key);
  const seen = new Set<string>();
  const channels = tracks.map((track) => {
    const { full, key } = destination(tree, track.element, track.attr);
    if (seen.has(key)) throw coded('bake/missing', { element: track.element, attr: track.attr }, 'Ambiguous control destination');
    seen.add(key);
    const tolerance = tolerances[track.attr] ?? 0;
    const exact = holds(track, fps, perFrame);
    // The greedy fit can take quadratic work. Longer channels keep exact holds.
    const long = tolerance > 0 && track.values.length > 512;
    const fit = !long && tolerance > 0 ? fitted(track, fps, tolerance) : [];
    const stops = fit.length && fit.length < exact.length ? fit : exact;
    const why = (long ? 'long' : undefined) as BakeTarget['why'];
    return { track, full, tolerance, exact, stops, why };
  });

  for (let pass = 0; pass < 2; pass++) {
    const edit = prepareTsxAttrs(dir, file, (_, base) => {
      if (base !== text) throw coded('bake/changed', {}, 'Bake target changed since its preview');
      return channels.map(({ full, track, stops }) => ({ element: full, attr: track.attr, value: recordingSource(stops).value }));
    });
    const checked = sampled.verify(edit.text);
    let retry = false;
    const targets = channels.map((channel, index): BakeTarget => {
      const { track, tolerance, stops, exact, why } = channel;
      const { element, attr, first, offset, values } = track;
      const actual = checked[index];
      if (actual.first !== first || actual.values.length !== values.length) throw coded('bake/changed', {}, 'Bake window changed since its preview');
      let maxError = 0,
        worstFrame = first;
      for (let i = 0; i < values.length; i++) {
        const error = Math.abs(values[i] - actual.values[i]);
        if (error > maxError) {
          maxError = error;
          worstFrame = first + i;
        }
      }
      if (maxError > tolerance) {
        if (stops === exact) throw coded('bake/unverified', { element, attr, frame: worstFrame }, `Cannot preserve ${element}.${attr} at frame ${worstFrame}`);
        channel.stops = exact;
        channel.why = 'missed';
        retry = true;
      }
      return { element, attr, keys: stops.length, sampled: values.length, first, offset, maxError, worstFrame, fallback: !!why, ...(why ? { why } : {}) };
    });
    if (!retry)
      return {
        preview: { before, fps, targets },
        write() {
          sampled.checkCurrent();
          return edit.write();
        },
      };
  }
  throw coded('bake/unverified', { element: '', attr: '', frame: undefined }, 'Cannot verify control keys');
}

// The revision covers every imported file, so a change to the source, a dependency or the project's configuration
// refuses an old preview, as does a change of target or options.
const revision = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Every independent expression one control drives, baked together or not at all. Its input keys stay. */
export async function bakePlan(dir: string, input: { path: string; element: string; control: number } & Options) {
  const { path: file, element, control, tolerances = {}, perFrame = false } = input;
  if (perFrame && Object.keys(tolerances).length) throw Error('Choose perFrame or tolerances');
  const { text, tree } = readTsx(dir, file);
  const sampled = await controlTracks(dir, file, element, text);
  const before = revision([file, sampled.sources, element, control, perFrame, Object.entries(tolerances).sort()]);
  if (inlineTarget(file, tree, element, control)?.binding?.owner === undefined) throw Error('Choose an independent composition or layer control');
  return plan(dir, file, text, tree, sampled, before, input);
}

/** One numeric expression, alone: other attributes reading the same inputs stay live. */
export async function bakeExpressionPlan(
  dir: string,
  input: { path: string; element: string; attr: string; tolerance?: number } & Omit<Options, 'tolerances'>,
) {
  const { path: file, attr, tolerance, perFrame = false } = input;
  if (perFrame && tolerance) throw Error('Choose perFrame or tolerance');
  const { text, tree } = readTsx(dir, file);
  const found = findElement(tree, input.element);
  if ('why' in found) throw coded('bake/missing', { element: input.element, attr }, found.why);
  if (!Object.hasOwn(found.el.attrs, attr))
    throw coded('bake/not_expression', { element: input.element, attr }, `${input.element}.${attr} is not written on it`);
  const element = found.path.slice(1).join('/');
  const sampled = await expressionTracks(dir, file, [[element, attr]], text);
  const before = revision([file, sampled.sources, element, attr, perFrame, tolerance ?? 0]);
  return plan(dir, file, text, tree, sampled, before, { before: input.before, perFrame, tolerances: tolerance ? { [attr]: tolerance } : {} });
}
