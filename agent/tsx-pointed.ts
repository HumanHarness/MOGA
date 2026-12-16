// A moment, a note or an @-mention on a composition written in TSX as the agent reads it, cited the way a code tool cites
// code (issue #1749): the file, each element by the name edit_tsx takes with its tag, the lines that write it and what
// the source does not show (its stretch on the film's clock, the part of the moment it is in, on the film's clock and its
// own). Only the elements the person picked bring their lines; the others on screen are one line each, so the agent can
// act without reading the file and is not sent what it does not need. How much each part gives is POINT_STYLE, measured
// live by scripts/agent-pointed-ab.ts.
import { elementTimeAttrs } from '../ops/where.ts';
import type { WhereElement } from '../core/types.ts';
import { tsxLive, tsxPlaceOf, type TsxPlace, type TsxWhere } from '../ops/tsx-where.ts';
import { describedLine, descriptionOf, readDescriptions } from '../ops/descriptions.ts';
import { valueOf } from '../core/tsx-values.ts';
import { findElement } from '../core/tsx-attr.ts';
import type { Project } from '../ops/project.ts';

/** What a pointed TSX composition gives. source: whose lines come with it (the elements picked, every element listed,
 * none); numbered: each
 * source line opens with its number; lines: the most lines one element brings; dedupe: give no element's lines when the
 * same message carries them (agent/composition-index.ts); fold: past this many elements on screen and not picked, each
 * is its id and label alone; index: what <composition-now> carries of a TSX composition (its source, an outline of its
 * elements, or only its format); values: each keyed attribute of a picked element at the moment, with the keys around it;
 * leaves: with nothing picked, the elements on screen that draw something themselves (no children) bring their lines as
 * picked ones do, when there are at most this many; tree: the folded list is indented as the elements nest, each by its
 * id alone (its path is the ids above it). */
export type PointStyle = {
  source: 'picked' | 'all' | 'none';
  fold: number;
  numbered: boolean;
  lines: number;
  dedupe: boolean;
  index: 'whole' | 'outline' | 'none' | 'auto';
  values: boolean;
  leaves: number;
  tree: boolean;
};
export const POINT_STYLE: PointStyle = {
  source: 'picked',
  fold: 30,
  numbered: true,
  lines: 40,
  dedupe: true,
  index: 'whole',
  values: false,
  leaves: 0,
  tree: false,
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
function sourceOf(w: TsxWhere, e: TsxPlace, style: PointStyle): string {
  const all = w.source.split('\n');
  const until = Math.min(e.to, e.from + style.lines - 1);
  const width = String(until).length;
  const out = all.slice(e.from - 1, until).map((l, i) => (style.numbered ? `${String(e.from + i).padStart(width)}|${l}` : l));
  if (until < e.to) out.push(`… (to line ${e.to}: read_tsx reads the rest)`);
  return out.join('\n');
}

/** What the same message carries of a composition's source (<composition-now>): its first `lines` lines. */
export type Shown = { composition: string; lines: number };

/** What a person calls an element: its timeline label, else the start of its text. */
export function labelOf(w: TsxWhere, e: TsxPlace): string {
  const f = findElement(w.tree, e.path.slice(1).join('/'));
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
  about: { t: number; to?: number; layer?: string; layers?: string[] },
  style: PointStyle = POINT_STYLE,
  shown = 0,
): { attrs: string; body: string; els: TsxPlace[] } {
  const to = about.to !== undefined && about.to > about.t ? about.to : undefined;
  const named = [...new Set([...(about.layer ? [about.layer] : []), ...(about.layers ?? [])])];
  const namedEls = named.flatMap((n) => tsxPlaceOf(w, n) ?? []);
  const gone = named.filter((n) => !tsxPlaceOf(w, n));
  const onScreen = tsxLive(w, about.t, to);
  // nothing picked: the elements that draw something themselves stand for what the person means, when they are few
  const drawn = onScreen.filter(
    (e) => !onScreen.some((o) => o !== e && o.path.length > e.path.length && o.path.slice(0, e.path.length).join('/') === e.path.join('/')),
  );
  const picked = namedEls.length || !style.leaves || drawn.length > style.leaves ? namedEls : drawn;
  const live = onScreen.filter((e) => !picked.includes(e));
  const wanted = (isPicked: boolean) => style.source === 'all' || (style.source === 'picked' && isPicked);
  const now = (e: TsxPlace) => {
    const got = style.values && valuesAt(w, e, about.t);
    return got ? `\n    <now t="${about.t}">${got}</now>` : '';
  };
  const block = (e: TsxPlace, isPicked: boolean) =>
    `<element id="${e.name}" tag="${e.tag}"${e.src ? ` from="${e.src}"` : ''} lines="${linesAttr(e)}"${timeAttrs(e, about.t, to)}${wanted(isPicked) && e.to <= shown ? ' source="above"' : ''}>` +
    (isPicked ? now(e) : '') +
    (wanted(isPicked) && e.to > shown ? `\n${sourceOf(w, e, style)}\n  </element>` : isPicked && style.values ? '\n  </element>' : '</element>');
  let body = picked.map((e) => '\n  ' + block(e, true)).join('');
  if (live.length) {
    const folded = live.length > style.fold;
    const depth = (e: TsxPlace) => (style.tree ? '  '.repeat(e.ref.split('/').length - 1) : '');
    const one = (e: TsxPlace) =>
      folded
        ? `${depth(e)}${style.tree ? e.path.at(-1) : e.name}${labelOf(w, e) ? ` "${labelOf(w, e)}"` : ''}`
        : `${e.name} ${e.tag}${e.src ? ` from=${e.src}` : ''}${labelOf(w, e) ? ` "${labelOf(w, e)}"` : ''} lines=${linesAttr(e)}${timeAttrs(e, about.t, to).replace(/ ([\w-]+)="([^"]*)"/g, ' $1=$2')}`;
    body +=
      style.source === 'all'
        ? live.map((e) => '\n  ' + block(e, false)).join('')
        : `\n  <${named.length ? 'also-here' : 'here'}>\n    ${live.map(one).join('\n    ')}\n  </${named.length ? 'also-here' : 'here'}>`;
  }
  const attrs = ` file="${w.file}"${gone.length ? ` gone="${gone.join(', ')}"` : ''}`;
  return { attrs, body, els: [...picked, ...live] };
}

/** An @-mention of one element of a TSX composition: its file, lines, stretch and source. */
export function tsxElementRef(w: TsxWhere, name: string, tag: string, composition: string, style: PointStyle = POINT_STYLE): string | null {
  const e = tsxPlaceOf(w, name);
  if (!e) return null;
  return `<${tag} kind="element" composition="${composition}" file="${w.file}" id="${e.name}" tag="${e.tag}"${e.src ? ` from="${e.src}"` : ''} lines="${linesAttr(e)}" time="${e.start}–${e.end}s">\n${sourceOf(w, e, style)}\n</${tag}>`;
}

/** What the pictures and clips among these elements show, as described (ops/descriptions.ts shownIn for JSON). */
export function tsxShown(p: Project, w: TsxWhere, els: TsxPlace[]): string[] {
  const all = readDescriptions(p);
  return els.flatMap((e) => {
    const f = findElement(w.tree, e.path.slice(1).join('/'));
    if ('why' in f || (e.tag !== 'Image' && e.tag !== 'Video') || !f.el.attrs.src) return [];
    const v = valueOf(f.el.attrs.src);
    if (v.kind !== 'text') return [];
    const d = descriptionOf(p, v.text, all);
    return [`<shows element="${e.name}" src="${v.text}">${d ? describedLine(d) : 'not described yet'}</shows>`];
  });
}
