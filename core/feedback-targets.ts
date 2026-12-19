// What a piece of feedback is about (its targets) and where it sits in time, as docs/decisions/feedback.md decides:
// targets name things by path from the feedback's home composition ("launch/hero"), never by a hidden id; the time is
// worked out from the target it was said about (time.from), or is a fixed moment or stretch on the home's own clock.
// Records from before (layer, layers, track, region, t..to, anchor) are read into the same shape (feedbackShape).

/** A part of the frame, in composition pixels. */
export type TargetRegion = { x: number; y: number; w: number; h: number };

/** One thing a piece of feedback is about. Paths start at the home composition: `launch/hero`, `launch/badge/ring`. */
export type Target =
  /** kind: what the element was when it was said (a Text, a Video): one of another kind at that path is not it. removed:
   * an edit took it away (docs/decisions/feedback.md#rebuilt); there again of the same kind, it is rebuilt. */
  | { element: string; kind?: string; removed?: true }
  | { node: string }
  /** Keyframes of one value of an element, by their times on the element's own clock; no `at`: the value as a whole. */
  | { keys: string; value: string; at?: number[] }
  | { region: TargetRegion };

/**
 * Where it sits in time. `from`: the index of the target it was said about, the time following it; for an element,
 * `offset` is seconds on the element's own clock (from the start of what it plays) and `length` the stretch's. `clock`:
 * a fixed moment or stretch on the home composition's own clock, for feedback about no element.
 */
export type FeedbackTime = { from: number; offset?: number; length?: number } | { clock: { t: number; to?: number } };

/** The shape every piece of feedback is read in. */
export type FeedbackShape = { targets: Target[]; time: FeedbackTime };

export const pathOf = (home: string, id: string) => `${home}/${id}`;
/** The id at the end of a path: what the element is called in its composition. */
export const idOfPath = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The path a target names (none for a region). */
export function targetPath(g: Target): string | undefined {
  if ('element' in g) return g.element;
  if ('node' in g) return g.node;
  if ('keys' in g) return g.keys;
  return undefined;
}

/** What a record from before needs from the composition to be read as targets. */
export type Look = {
  /** Every element on that track. */
  track?: (track: string) => string[];
  /** Where the element's own clock starts on the home's clock (start minus what it skips of what it plays), if it is there. */
  clockStart?: (id: string) => number | undefined;
  /** What the element is (its type), if it is there. */
  kind?: (id: string) => string | undefined;
};

type Old = {
  composition?: string;
  layer?: string;
  layers?: string[];
  track?: string;
  region?: TargetRegion;
  t?: number;
  from?: number;
  to?: number;
  anchor?: { offset: number; in?: string };
  targets?: Target[];
  time?: FeedbackTime;
};

const round = (n: number) => +n.toFixed(3);

/**
 * A record's targets and time: as stored, or worked out from the fields of before. An element (layer), the elements
 * picked (layers) and a track's elements become element targets, a region a region target; the time follows the first
 * element, at the offset on its own clock where `look` can tell it (else where the record's anchor put it from the
 * element's start), and is a fixed moment or stretch when the record names no element.
 */
export function feedbackShape(e: Old, look: Look = {}): FeedbackShape {
  if (e.targets && e.time) return { targets: e.targets, time: e.time };
  const home = e.composition ?? '';
  const ids = [...new Set([...(e.layer ? [e.layer] : []), ...(e.layers ?? []), ...(e.track ? (look.track?.(e.track) ?? []) : [])])];
  const targets: Target[] = [
    ...ids.map((id) => ((k) => ({ element: pathOf(home, id), ...(k ? { kind: k } : {}) }))(look.kind?.(id))),
    ...(e.region ? [{ region: e.region }] : []),
  ];
  const t = e.t ?? e.from ?? 0;
  const to = e.to !== undefined && e.to > t ? e.to : undefined;
  if (!ids.length) return { targets, time: { clock: { t, ...(to !== undefined ? { to: round(to) } : {}) } } };
  const start = look.clockStart?.(ids[0]!);
  const offset = start !== undefined ? t - start : e.anchor && e.anchor.in === undefined ? e.anchor.offset : t;
  return { targets, time: { from: 0, offset: round(offset), ...(to !== undefined ? { length: round(to - t) } : {}) } };
}

/** Where an element's own clock starts on its composition's clock: its start, less what it skips of what it plays. */
export const ownClockStart = (start: number, props: { in?: unknown; rate?: unknown } | undefined) => start - Number(props?.in ?? 0) / Number(props?.rate ?? 1);

/**
 * Throws unless `s` is a shape a note on `home` can keep: each target names one thing (an element, node or keyframes by
 * a path in `home`, or a region), and time.from is one of its element or keyframes targets.
 */
export function checkShape(s: FeedbackShape, home: string): void {
  s.targets.forEach((g, k) => {
    const named = ['element', 'node', 'keys', 'region'].filter((x) => x in g);
    if (named.length !== 1) throw new Error(`targets[${k}] names ${named.length ? named.join(' and ') : 'nothing'}: give one of element, node, keys or region`);
    const path = targetPath(g);
    if (path !== undefined && !path.startsWith(`${home}/`)) throw new Error(`targets[${k}]: "${path}" is not a path in ${home} (as ${pathOf(home, 'hero')})`);
    if ('keys' in g && typeof g.value !== 'string') throw new Error(`targets[${k}]: keys takes value, the value keyed`);
  });
  if ('from' in s.time) {
    const g = s.targets[s.time.from];
    if (!g || !('element' in g || 'keys' in g)) throw new Error(`time.from ${s.time.from} is not an element or keys target`);
  }
}

/** The nodes a piece of feedback is about, each `layer/node` in its composition (a node target names it by its path). */
export function nodePaths(targets: readonly Target[] | undefined, composition: string): string[] {
  return (targets ?? []).flatMap((g) => ('node' in g && g.node.startsWith(`${composition}/`) ? [g.node.slice(composition.length + 1)] : []));
}

/** Those nodes as the agent reads them on a note's or a quote's tag: ` nodes="layer/node, …"`, '' for none. */
export const nodesAttr = (nodes: readonly string[] | undefined) => (nodes?.length ? ` nodes="${nodes.join(', ')}"` : '');

/** A keyframes target: an element's keyframes of one value. */
export type Keys = Extract<Target, { keys: string }>;

/** Keyframes a piece of feedback or a quote is about, as the agent reads them: one tag per value, '' for none. */
export function keysTags(targets: readonly Target[] | undefined): string {
  const keys = (targets ?? []).filter((g): g is Keys => 'keys' in g);
  return keys.map((g) => `\n<keys element="${g.keys}" value="${g.value}"${g.at?.length ? ` at="${g.at.join(', ')}"` : ''}/>`).join('');
}
