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
 * none); others: how many of the elements on screen that were not picked are listed, one line each; numbered: each
 * source line opens with its number; lines: the most lines one element brings; dedupe: give no element's lines when the
 * same message carries the whole file (agent/composition-index.ts). */
export type PointStyle = { source: 'picked' | 'all' | 'none'; others: number; numbered: boolean; lines: number; dedupe: boolean };
export const POINT_STYLE: PointStyle = { source: 'picked', others: 30, numbered: true, lines: 40, dedupe: true };

/** An element's times as a <moment> says them (ops/where.ts elementTimeAttrs), from its stretch. */
function timeAttrs(e: TsxPlace, t: number, to?: number): string {
  const r3 = (x: number) => +x.toFixed(3);
  const w: WhereElement = { id: e.name, type: e.tag, pointer: '', nesting: [], start: e.start, end: e.end };
  if (to === undefined ? e.start <= t && t < e.end : Math.min(to, e.end) > Math.max(t, e.start)) {
    const from = to === undefined ? t : Math.max(t, e.start);
    const until = to === undefined ? t : Math.min(to, e.end);
    if (to !== undefined) w.inStretch = { start: r3(from), end: r3(until) };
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
  const picked = named.flatMap((n) => tsxPlaceOf(w, n) ?? []);
  const gone = named.filter((n) => !tsxPlaceOf(w, n));
  const live = tsxLive(w, about.t, to).filter((e) => !picked.includes(e));
  const wanted = (isPicked: boolean) => style.source === 'all' || (style.source === 'picked' && isPicked);
  const block = (e: TsxPlace, isPicked: boolean) =>
    `<element id="${e.name}" tag="${e.tag}" lines="${linesAttr(e)}"${timeAttrs(e, about.t, to)}${wanted(isPicked) && e.to <= shown ? ' source="above"' : ''}>` +
    (wanted(isPicked) && e.to > shown ? `\n${sourceOf(w, e, style)}\n  </element>` : '</element>');
  let body = picked.map((e) => '\n  ' + block(e, true)).join('');
  const listed = live.slice(0, style.others);
  if (listed.length) {
    const one = (e: TsxPlace) => `${e.name} ${e.tag} lines=${linesAttr(e)}${timeAttrs(e, about.t, to).replace(/ ([\w-]+)="([^"]*)"/g, ' $1=$2')}`;
    const rest = live.length > listed.length ? `\n    … ${live.length - listed.length} more on screen (read_tsx lists them)` : '';
    body +=
      style.source === 'all'
        ? listed.map((e) => '\n  ' + block(e, false)).join('') + rest
        : `\n  <${picked.length ? 'also-here' : 'here'}>\n    ${listed.map(one).join('\n    ')}${rest}\n  </${picked.length ? 'also-here' : 'here'}>`;
  }
  const attrs = ` file="${w.file}"${gone.length ? ` gone="${gone.join(', ')}"` : ''}`;
  return { attrs, body, els: [...picked, ...live] };
}

/** An @-mention of one element of a TSX composition: its file, lines, stretch and source. */
export function tsxElementRef(w: TsxWhere, name: string, tag: string, composition: string, style: PointStyle = POINT_STYLE): string | null {
  const e = tsxPlaceOf(w, name);
  if (!e) return null;
  return `<${tag} kind="element" composition="${composition}" file="${w.file}" id="${e.name}" tag="${e.tag}" lines="${linesAttr(e)}" time="${e.start}–${e.end}s">\n${sourceOf(w, e, style)}\n</${tag}>`;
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
