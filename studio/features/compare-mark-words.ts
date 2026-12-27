// A change on compare mode's timeline in words, icons and colours: what a bar says after its name (入点 −0.6s, 字号
// 120→168), and how a value reads.
import { t as tr } from 'nsh/i18n';
import { valueOf } from '../../core/tsx-values.ts';
import type { IconName } from '../ui/icons';
import type { Label } from '../ui/labels';
import { attrLabel } from './attr-labels';
import type { Mark, MarkField, MarkKind } from './compare-marks';
import { DIFF_LOOK } from './diff-status';

export const KIND_ICON: Record<MarkKind, IconName> = { changed: 'pencil-line', added: 'plus', removed: 'minus', follows: 'arrow-right' };
/** Each kind in its status's colour; what only follows has none. */
export const KIND_LOOK: Partial<Record<MarkKind, Label>> = DIFF_LOOK;
const KIND_WORD = { changed: 'compare.kind_changed', added: 'compare.kind_added', removed: 'compare.kind_removed', follows: 'compare.kind_follows' } as const;
export const kindName = (k: MarkKind) => tr(KIND_WORD[k]);

const round = (n: number) => String(Math.round(n * 100) / 100);
export const seconds = (t: number) => `${round(t)}s`;
/** Seconds moved, with which way. */
const signed = (t: number) => `${t < 0 ? '−' : '+'}${seconds(Math.abs(t))}`;
export const stampOf = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** A value as a person reads it: a number, words, or how many keyframes; as written when it is none of them. */
export function fieldText(src: string | undefined): string {
  if (src === undefined) return '–';
  // only how many keyframes there are is said, the same at any rate
  const v = valueOf(src, 30);
  if (v.kind === 'number') return String(Math.round(v.n * 1000) / 1000);
  if (v.kind === 'text') return v.text;
  if (v.kind === 'keys') return tr('compare.keyframes', { n: v.stops.length });
  return src.replace(/^\{(.*)\}$/s, '$1');
}
/** A value's name, after the node's it is on when it is inside a track's clip. */
export const fieldName = (f: MarkField) => `${f.node ? `${f.node} · ` : ''}${attrLabel(f.tag, f.attr)}`;

/** The longest value a bar spells out; a longer one, a colour or keyframes say only which value changed. */
const SHORT = 8;
function fieldWords(f: MarkField): string {
  const kind = (s: string | undefined) => (s === undefined ? undefined : valueOf(s).kind);
  const [a, b] = [fieldText(f.before), fieldText(f.after)];
  const plain = [f.before, f.after].every((s) => ['number', 'text', 'switch'].includes(kind(s) ?? '')) && a.length <= SHORT && b.length <= SHORT;
  return plain && !b.startsWith('#') ? `${attrLabel(f.tag, f.attr)} ${a}→${b}` : attrLabel(f.tag, f.attr);
}

/** What happened to it, most telling first. `track`: a track's name by its id. */
export function wordsOf(m: Mark, track: (id: string) => string): string[] {
  if (m.kind === 'added' || m.kind === 'removed') return [kindName(m.kind)];
  if (m.kind === 'follows') return [tr('compare.follows_by', { by: signed(m.followed ?? 0) })];
  if (!m.kind) return m.inside ? [tr('compare.inside', { n: m.inside })] : [];
  const out: string[] = [];
  if (m.from !== undefined && m.after) out.push(tr('compare.track_from', { from: track(m.from), to: track(m.after.row) }));
  const [ds, de] = [m.moved?.start ?? 0, m.moved?.end ?? 0];
  const still = (t: number) => Math.abs(t) < 0.005;
  if (!still(ds) && Math.abs(ds - de) < 0.005) out.push(tr('compare.moved_by', { by: signed(ds) }));
  else {
    if (!still(ds)) out.push(tr('compare.start_by', { by: signed(ds) }));
    if (!still(de)) out.push(tr('compare.end_by', { by: signed(de) }));
  }
  out.push(...m.fields.map(fieldWords));
  if (m.inside) out.push(tr('compare.inside', { n: m.inside }));
  return out;
}
