// edit_elements { script }: change many elements of a composition with a few lines of JavaScript (DSH's Code Mode, for elements).
// An agent that aligns, distributes, staggers or retimes a dozen elements otherwise writes a dozen entries of literal
// numbers it computed in its head; here it writes the rule once (`cards.forEach((e, k) => e.x = 300 + k * 240)`) and
// the numbers come out exact. The script sees each element with its geometry and its times on the composition's own
// clock, changes them through plain assignments, and the result is saved as one change like any other edit.
import vm from 'node:vm';
import { groupTransform } from '../core/compiled-layers.ts';
import { anchorValue } from '../core/placement.ts';
import { MG } from './project.ts';
import type { Compiled, Doc, Layer } from '../core/types.ts';
import { coded } from '../core/error-code.ts';

/** Position places the element's local anchor in its parent. Edges describe the resting, unrotated box before
 * scale. start and end are seconds on the top composition's clock. */
type View = Record<string, unknown>;

export type ScriptResult = {
  changedIn?: Record<string, number>;
  changed: Record<string, Record<string, unknown>>;
  log?: string[];
  result?: unknown;
};

const NUM = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : null);
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Run `code` against a draft of the document. `c` is the composition compiled as it was before (geometry, resolved
 * tokens, absolute times); `assets` gives an element the motion its asset carries when it has none of its own.
 */
export function runScript(doc: Doc, c: Compiled, assets: Record<string, { motion?: unknown[] }>, code: string): ScriptResult {
  const fps = c.meta.fps;
  const before = new Map<string, string>();
  const views: View[] = [];
  const byId = new Map<string, View>();
  const walk = (ls: Layer[]) => {
    for (const raw of ls) {
      before.set(raw.id, JSON.stringify(raw));
      const k = MG.layerOf(c, raw.id);
      const g = MG.groupOf(c, raw.id);
      const span = g ?? k;
      if (!span) continue;
      // an element's own start and end count from the start of the composition it is in
      const parent = MG.groupOf(c, (k ? k.group : g?.parent) ?? '')?.start ?? 0;
      const own = (p: string) => NUM(raw.props?.[p]);
      const placement = k ?? (g && groupTransform(c, g));
      const got = (p: string) => own(p) ?? (placement ? NUM(MG.resolve(placement.props[p] as never, c.tokens)) : null);
      const anchor = (p: 'anchorX' | 'anchorY') => anchorValue(p, { [p]: got(p), w: got('w'), h: got('h') });
      const setProp = (p: string, v: unknown) => {
        raw.props = {
          ...raw.props,
          [p]: typeof v === 'number' ? round(v) : v,
        } as Layer['props'];
      };
      const frame = (t: number) => Math.round(t * fps) / fps;
      // its times as the script has left them so far, on the top composition's clock
      const at = { s: span.start, e: span.end };
      const move = (dt: number) => {
        at.s = frame(at.s + dt);
        at.e = frame(at.e + dt);
        raw.start = round(at.s - parent);
        if (raw.end !== undefined || g) raw.end = round(at.e - parent);
      };
      const v: View = {
        id: raw.id,
        // the name edit_elements gives it, which a script reaches for too
        element: raw.id,
        use: raw.use ?? null,
        type: k?.type ?? 'composition',
        in: k ? k.group : (g?.parent ?? ''),
        text: k?.props.text ?? null,
        isComposition: !!g,
        get props() {
          return (raw.props ??= {});
        },
        set(props: Record<string, unknown>) {
          for (const [p, x] of Object.entries(props)) setProp(p, x);
          return v;
        },
        get motion() {
          // its own list, or a copy of its asset's that becomes its own once it is changed
          if (!raw.motion) raw.motion = structuredClone((raw.use && assets[raw.use]?.motion) || []) as Layer['motion'];
          return raw.motion;
        },
        set motion(m: unknown) {
          raw.motion = m as Layer['motion'];
        },
        get start() {
          return round(at.s);
        },
        /** Moves it in time, keeping its length (as dragging it on the timeline does). */
        set start(t: number) {
          move(frame(t) - at.s);
        },
        get end() {
          return round(at.e);
        },
        /** Trims or extends its end. */
        set end(t: number) {
          at.e = frame(t);
          raw.end = round(at.e - parent);
        },
        /** Move it in time by dt seconds, keeping its length. */
        shift(dt: number) {
          move(dt);
          return v;
        },
      };
      for (const p of ['anchorX', 'anchorY', 'x', 'y', 'w', 'h', 'opacity', 'scale', 'rotate', 'fontSize']) {
        Object.defineProperty(v, p, {
          enumerable: true,
          get: () => (p === 'anchorX' || p === 'anchorY' ? anchor(p) : got(p)),
          set: (x: number) => {
            setProp(p, x);
          },
        });
      }
      const edge = (name: string, axis: 'x' | 'y', far: boolean) => {
        const offset = () => (far ? (got(axis === 'x' ? 'w' : 'h') ?? 0) : 0) - (anchor(axis === 'x' ? 'anchorX' : 'anchorY') ?? 0);
        Object.defineProperty(v, name, {
          enumerable: true,
          get: () => (got(axis) ?? 0) + offset(),
          set: (x: number) => {
            setProp(axis, x - offset());
          },
        });
      };
      edge('left', 'x', false);
      edge('right', 'x', true);
      edge('top', 'y', false);
      edge('bottom', 'y', true);
      views.push(v);
      byId.set(raw.id, v);
      if (raw.elements) walk(raw.elements);
    }
  };
  walk(doc.elements ?? []);

  // whether an element is anywhere inside a nested composition
  const parentOf = new Map(views.map((e) => [e.id as string, e.in as string]));
  const isUnder = (id: string, group: string): boolean => {
    for (let p = parentOf.get(id); p; p = parentOf.get(p)) if (p === group) return true;
    return false;
  };
  const log: string[] = [];
  const glob = (p: string | RegExp) => {
    const re =
      p instanceof RegExp
        ? p
        : new RegExp(
            `^${p
              .replace(/[.+^${}()|[\]\\]/g, '\\$&')
              .replace(/\*/g, '.*')
              .replace(/\?/g, '.')}$`,
          );
    return views.filter((e) => !e.isComposition && re.test(e.id as string));
  };
  const sandbox = {
    // `comps` addresses inline compositions separately from their contents.
    els: views.filter((e) => !e.isComposition),
    comps: views.filter((e) => e.isComposition),
    inside: (id: string) => views.filter((e) => !e.isComposition && (e.in === id || isUnder(e.id as string, id))),
    el: (id: string) => {
      const v = byId.get(id);
      if (!v) throw coded('element/missing', { id }, `element "${id}" not found`);
      return v;
    },
    $: glob,
    W: c.meta.width,
    H: c.meta.height,
    fps,
    duration: round(c.frames / fps),
    console: {
      log: (...a: unknown[]) => log.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')),
    },
    Math,
    JSON,
  };
  let result: unknown;
  try {
    result = vm.runInNewContext(`(() => {\n${code}\n})()`, sandbox, {
      timeout: 1000,
      filename: 'script',
    });
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    // the slip a model makes most: an element with no preset of its own has e.motion = []
    const hint = /reading '0'|setting 'at'|reading 'at'/.test(m) ? ' (an element without a preset has e.motion = []: assign e.motion = [{ use, at }])' : '';
    throw new Error(`the script threw: ${m}${hint}`);
  }
  // what changed, field by field, so the answer shows the numbers the script produced
  const changed: ScriptResult['changed'] = {};
  const diff = (ls: Layer[]) => {
    for (const raw of ls) {
      const was = before.get(raw.id);
      const now = JSON.stringify(raw);
      if (was !== now) {
        const old = was ? (JSON.parse(was) as Record<string, any>) : {};
        const d: Record<string, unknown> = {};
        for (const f of ['start', 'end', 'motion'] as const) if (JSON.stringify(old[f]) !== JSON.stringify((raw as any)[f])) d[f] = (raw as any)[f] ?? null;
        for (const [p, x] of Object.entries(raw.props ?? {})) if (JSON.stringify(old.props?.[p]) !== JSON.stringify(x)) d[p] = x;
        if (Object.keys(d).length) changed[raw.id] = d;
      }
      if (raw.elements) diff(raw.elements);
    }
  };
  diff(doc.elements ?? []);
  // how many it changed in each nested composition, so a script that reached too far shows at a glance
  const where: Record<string, number> = {};
  for (const id of Object.keys(changed)) {
    const k = (parentOf.get(id) ?? '') || '(top)';
    where[k] = (where[k] ?? 0) + 1;
  }
  return {
    changedIn: where,
    changed,
    ...(log.length ? { log: log.slice(0, 50) } : {}),
    ...(result !== undefined ? { result: JSON.parse(JSON.stringify(result) ?? 'null') } : {}),
  };
}
