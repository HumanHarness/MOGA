// A moment, a note or an @-mention on a composition written in TSX as the agent reads it, cited the way a code tool cites
// code (issue #1749): the file, each element by the name edit_tsx takes with its tag, the lines that write it and what
// the source does not show (its stretch on the film's clock, the part of the moment it is in, on the film's clock and its
// own). Only the elements the person picked bring their lines; the others on screen are one line each, so the agent can
// act without reading the file and is not sent what it does not need. How much each part gives is POINT_STYLE, measured
// live by scripts/agent-pointed-ab.ts.
import { denseTree, overview } from './tsx-read.ts';
import { elementTimeAttrs } from '../ops/where.ts';
import type { WhereElement } from '../core/types.ts';
import { tsxLive, tsxPlaceOf, type TsxPlace, type TsxWhere } from '../ops/tsx-where.ts';
import { describedLine, descriptionOf, readDescriptions } from '../ops/descriptions.ts';
import { fpsOf } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import { findElement } from '../core/tsx-attr.ts';
import type { Project } from '../ops/project.ts';

/** What a pointed TSX composition gives. source: whose lines come with it (the elements picked, every element listed,
 * none); numbered: each
 * source line opens with its number; lines: the most lines one element brings; dedupe: give no element's lines when the
 * same message carries them (agent/composition-index.ts); fold: past this many elements on screen and not picked, each
 * is its id and label alone; index: what <composition-now> carries of a TSX composition (its source, an outline of its
 * elements, or only its format; auto: the source when the conversation's first message on it points at nothing, its
 * format alone when it points at something); values: each keyed attribute of a picked element at the moment, with the
 * keys around it (off: the compiler that gives them is async and composing is not, so only the A/B bench fills VALUES).
 * mention: what an @-mentioned TSX composition brings besides its header (its source, cut as composition-now cuts it).
 * The defaults are what scripts/agent-pointed-ab.ts and scripts/agent-context-ab.ts measured cheapest (issue #1749). */
export type PointStyle = {
  source: 'picked' | 'all' | 'none';
  fold: number;
  numbered: boolean;
  lines: number;
  dedupe: boolean;
  index: 'whole' | 'outline' | 'none' | 'auto';
  values: boolean;
  mention: 'header' | 'source';
};
export const POINT_STYLE: PointStyle = {
  source: 'picked',
  fold: 30,
  numbered: true,
  lines: 40,
  dedupe: true,
  index: 'auto',
  values: false,
  mention: 'source',
};

/** Each keyed attribute of an element at a moment, as the compiler gives it (ops/tsx-compile.ts tsxProps): filled before
 * the prompt is composed (the compiler is async, composing is not), read when style.values is on. */
export const VALUES = new Map<string, { name: string; value?: unknown; keys?: [number, number][] }[]>();
export const valuesKey = (composition: string, element: string, t: number) => `${composition}\u0000${element}\u0000${t}`;

/** An element's times as a <moment> says them (ops/where.ts elementTimeAttrs), from its stretch. */
function timeAttrs(e: TsxPlace, t: number, to?: number): string {
  const r3 = (x: number) => +x.toFixed(3);
  const w: WhereElement = { id: e.name, type: e.tag, pointer: '', nesting: [], start: e.start, end: e.end };
  if (to === undefined ? e.start <= t && t < e.end : Math.min(to, e.end) > Math.max(t, e.start)) {
    const from = to === undefined ? t : Math.max(t, e.start);
    const until = to === undefined ? t : Math.min(to, e.end);
    if (to !== undefined) w.inRange = { start: r3(from), end: r3(until) };
    w.own = { start: r3(from - e.start), ...(to !== undefined ? { end: r3(until - e.start) } : {}) };
  }
  return elementTimeAttrs(w);
}

const linesAttr = (e: TsxPlace) => (e.to > e.from ? `${e.from}-${e.to}` : `${e.from}`);

/** The lines that write an element, numbered as the style says, cut at style.lines. */
function sourceOf(from: TsxWhere, e: TsxPlace, style: PointStyle): string {
  const w = e.in ?? from;
  if (denseTree(w.source, w.tree)) return overview(w.source, { elements: [e.path.join('/')] }, 4000, w.tree);
  const all = w.source.split('\n');
  const until = Math.min(e.to, e.from + style.lines - 1);
  const width = String(until).length;
  const out = all.slice(e.from - 1, until).map((l, i) => (style.numbered ? `${String(e.from + i).padStart(width)}|${l}` : l));
  if (until < e.to) out.push(`… (to line ${e.to}: read the remaining lines with offset)`);
  return out.join('\n');
}

/** What the same message carries of a composition's source (<composition-now>): its first `lines` lines. */
export type Shown = { composition: string; lines: number };

/** What a person calls an element: its timeline label, else the start of its text. */
export function labelOf(w: TsxWhere, e: TsxPlace): string {
  const f = findElement((e.in ?? w).tree, e.path.slice(1).join('/'));
  if ('why' in f) return '';
  for (const k of ['label', 'text']) {
    const v = f.el.attrs[k] === undefined ? null : valueOf(f.el.attrs[k]!);
    if (v?.kind === 'text') return v.text.length > 24 ? v.text.slice(0, 24) + '…' : v.text;
  }
  return '';
}

/** A picked element's keyed attributes at t (VALUES), each its value then and the keyframes either side. */
function valuesAt(w: TsxWhere, e: TsxPlace, t: number): string {
  const got = VALUES.get(valuesKey(w.file, e.name, t));
  if (!got) return '';
  const r = (x: unknown) => (typeof x === 'number' ? +x.toFixed(3) : x);
  const own = t - e.start;
  return got
    .filter((p) => p.keys?.length)
    .map((p) => {
      const ks = p.keys!;
      const after = ks.findIndex(([at]) => at > own);
      const near = after < 0 ? ks.slice(-1) : after === 0 ? ks.slice(0, 1) : ks.slice(after - 1, after + 1);
      return `${p.name}=${r(p.value)} (keys ${near.map(([at, v]) => `${r(at)}:${r(v)}`).join(' → ')}${ks.length > near.length ? `, ${ks.length} in all` : ''})`;
    })
    .join('; ');
}

/** The attributes and body of a <moment> or <note> on a TSX composition: the file; each element picked with its lines,
 * times and (as the style says) its source; then the others on screen then, one line each. shown: how many of the
 * file's first lines the same message already carries, which no element repeats (source="above"). */
export function tsxPointed(
  w: TsxWhere,
  about: { t: number; to?: number; layer?: string; layers?: string[]; nodes?: string[] },
  style: PointStyle = POINT_STYLE,
  shown = 0,
): { attrs: string; body: string; els: TsxPlace[] } {
  const to = about.to !== undefined && about.to > about.t ? about.to : undefined;
  const named = [...new Set([...(about.layer ? [about.layer] : []), ...(about.layers ?? [])])];
  const picked = named.flatMap((n) => tsxPlaceOf(w, n) ?? []);
  const gone = named.filter((n) => !tsxPlaceOf(w, n));
  const wanted = (isPicked: boolean) => style.source === 'all' || (style.source === 'picked' && isPicked);
  // what a picked element holds (a layer's nodes) is in its lines already when those are cited, so it is not named again
  const inside = (e: TsxPlace) =>
    wanted(true) && picked.some((p) => (p.in ?? w) === (e.in ?? w) && e.path.length > p.path.length && p.path.every((x, i) => e.path[i] === x));
  const live = tsxLive(w, about.t, to).filter((e) => !picked.some((p) => p.ref === e.ref) && !inside(e));
  const now = (e: TsxPlace) => {
    const got = style.values && valuesAt(w, e, about.t);
    return got ? `\n    <now t="${about.t}">${got}</now>` : '';
  };
  // the nodes of a picked layer the person pointed at, each with its own lines in the layer's
  const nodesIn = (e: TsxPlace) => {
    const own = (about.nodes ?? []).flatMap((n) => {
      const cut = n.lastIndexOf('/');
      const layer = n.slice(0, cut);
      if (layer !== e.name && layer !== e.ref && layer !== e.path.slice(1).join('/')) return [];
      const place = (e.in ?? w).elements.find((x) => x.path.join('/') === [...e.path, n.slice(cut + 1)].join('/'));
      return [`${n.slice(cut + 1)}${place ? ` (line${place.to > place.from ? 's' : ''} ${linesAttr(place)})` : ''}`];
    });
    return own.length ? ` nodes="${own.join(', ')}"` : '';
  };
  // over a stretch, the keyframes of those nodes inside it, as a quote's keyframes are said (keysTags), in the layer's time
  const nodeKeys = (e: TsxPlace) => {
    if (to === undefined) return '';
    const [from, until] = [Math.max(about.t, e.start) - e.start, Math.min(to, e.end) - e.start];
    const f = findElement((e.in ?? w).tree, e.path.slice(1).join('/'));
    if ('why' in f) return '';
    return (about.nodes ?? [])
      .flatMap((n) => {
        const el = f.el.children.find((c) => n === `${e.name}/${c.id}` || n === `${e.ref}/${c.id}` || n === `${e.path.slice(1).join('/')}/${c.id}`);
        return Object.entries(el?.attrs ?? {}).flatMap(([k, src]) => {
          const v = valueOf(src, fpsOf((e.in ?? w).tree));
          const at = v.kind === 'keys' ? v.stops.map((x) => x.at).filter((x) => x >= from - 1e-6 && x <= until + 1e-6) : [];
          return at.length ? [`\n    <keys node="${el!.id}" value="${k}" at="${at.map((x) => +x.toFixed(3)).join(', ')}"/>`] : [];
        });
      })
      .join('');
  };
  const above = (e: TsxPlace) => !e.in && e.to <= shown;
  const block = (e: TsxPlace, isPicked: boolean) =>
    `<element id="${e.name}" tag="${e.tag}"${isPicked ? nodesIn(e) : ''}${e.src ? ` from="${e.src}"` : ''}${e.page ? ` page="${e.page}"` : ''}${e.in ? ` file="${e.in.file}"` : ''} lines="${linesAttr(e)}"${timeAttrs(e, about.t, to)}${wanted(isPicked) && above(e) ? ' source="above"' : ''}>` +
    (isPicked ? now(e) + nodeKeys(e) : '') +
    (wanted(isPicked) && !above(e) ? `\n${sourceOf(w, e, style)}\n  </element>` : isPicked && (style.values || nodeKeys(e)) ? '\n  </element>' : '</element>');
  let body = picked.map((e) => '\n  ' + block(e, true)).join('');
  if (live.length) {
    const folded = live.length > style.fold;
    const one = (e: TsxPlace) =>
      folded
        ? `${e.name}${labelOf(w, e) ? ` "${labelOf(w, e)}"` : ''}`
        : `${e.name} ${e.tag}${e.src ? ` from=${e.src}` : ''}${e.page ? ` page=${e.page}` : ''}${labelOf(w, e) ? ` "${labelOf(w, e)}"` : ''}${e.in ? ` file=${e.in.file}` : ''} lines=${linesAttr(e)}${timeAttrs(e, about.t, to).replace(/ ([\w-]+)="([^"]*)"/g, ' $1=$2')}`;
    body +=
      style.source === 'all'
        ? live.map((e) => '\n  ' + block(e, false)).join('')
        : `\n  <${named.length ? 'also-here' : 'here'}>\n    ${live.map(one).join('\n    ')}\n  </${named.length ? 'also-here' : 'here'}>`;
  }
  const attrs = ` file="${w.file}"${gone.length ? ` gone="${gone.join(', ')}"` : ''}`;
  return { attrs, body, els: [...picked, ...live] };
}

/** An @-mention of one element of a TSX composition: its file, lines, stretch and source. */
export function tsxElementRef(
  w: TsxWhere,
  name: string,
  tag: string,
  composition: string,
  style: PointStyle = POINT_STYLE,
  /** One node of the layer's graph the person named in @ (and one of its values), said on the element's tag. */
  part: { node?: string; param?: string } = {},
): string | null {
  const e = tsxPlaceOf(w, name);
  if (!e) return null;
  const q = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const named = `${part.node ? ` node="${q(part.node)}"` : ''}${part.node && part.param ? ` param="${q(part.param)}"` : ''}`;
  return `<${tag} kind="element" composition="${composition}" file="${(e.in ?? w).file}" id="${e.name}"${named} tag="${e.tag}"${e.src ? ` from="${e.src}"` : ''}${e.page ? ` page="${e.page}"` : ''} lines="${linesAttr(e)}" time="${e.start}–${e.end}s">\n${sourceOf(w, e, style)}\n</${tag}>`;
}

/** What the pictures and clips among these elements show, as described. */
export function tsxShown(p: Project, w: TsxWhere, els: TsxPlace[]): string[] {
  const all = readDescriptions(p);
  return els.flatMap((e) => {
    const f = findElement((e.in ?? w).tree, e.path.slice(1).join('/'));
    if ('why' in f || (e.tag !== 'Image' && e.tag !== 'Video') || !f.el.attrs.src) return [];
    const v = valueOf(f.el.attrs.src);
    if (v.kind !== 'text') return [];
    const d = descriptionOf(p, v.text, all);
    return [`<shows element="${e.name}" src="${v.text}">${d ? describedLine(d) : 'not described yet'}</shows>`];
  });
}
