// What an edit answers an outside agent: that it worked, and only what it needs next (a new id, a name, lint errors),
// never the composition or its elements again. The agent reads every answer again on each later request of its turn,
// so a patch that answered with the whole composition (code layers' pages included) cost it some 30K tokens on every
// request after it. A failed edit answers with its error, as every operation does. The Studio and the command line
// keep the full answer.
import type { Doc } from '../core/types.ts';

/** Longest string, and longest list of plain values, an edit's answer still carries. */
const SHORT = 200;
const FEW = 20;

type El = Record<string, unknown> & { id?: string; elements?: El[] };
type Lint = { errors?: number; warnings?: number; reviews?: number; issues?: { severity?: string }[] };

/** Every element id of a document, nested ones included. */
function ids(els: El[] | undefined, out = new Set<string>()): Set<string> {
  for (const e of els ?? []) {
    if (typeof e.id === 'string') out.add(e.id);
    ids(e.elements, out);
  }
  return out;
}

const plain = (v: unknown) => v === null || ['number', 'boolean'].includes(typeof v) || (typeof v === 'string' && v.length <= SHORT);
/** A value an agent may need next: a plain value, or a few of them. */
const small = (v: unknown) => plain(v) || (Array.isArray(v) && v.length <= FEW && v.every(plain));

/** Lint after an edit: its counts, and the errors themselves (warnings and reviews: lint lists them). */
function slimLint(l: Lint): unknown {
  const errors = (l.issues ?? []).filter((x) => x.severity === 'error');
  const more = (l.warnings ?? 0) + (l.reviews ?? 0) > 0;
  return {
    errors: l.errors ?? errors.length,
    ...(l.warnings ? { warnings: l.warnings } : {}),
    ...(l.reviews ? { reviews: l.reviews } : {}),
    ...(errors.length ? { issues: errors } : {}),
    ...(more ? { more: 'lint { composition } lists the warnings' } : {}),
  };
}

/** A conflict with its values kept when short (a whole element is long: changes shows it). */
const slimConflict = (c: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v === undefined || plain(v) ? v : 'changes { from, to } shows it']));
const isDoc = (r: unknown): r is Doc & Record<string, unknown> =>
  !!r && typeof r === 'object' && Array.isArray((r as Doc).elements) && 'version' in r && 'meta' in r;

/** An edit's answer for an agent: ok, the version it made in the history (commit, the id a reply cites as
 * <mention kind="commit" id="…"/>; commits when it made several), the ids it added or removed (against `before`, when
 * it answered with the document), lint errors, what to look at in what it wrote (put_component's review), and whatever
 * else it said that is a short plain value (a new element's id, a name). */
export function compactEdit(result: unknown, composition: string | undefined, before: Doc | undefined, made: string[] = []): unknown {
  const versions: Record<string, unknown> = made.length ? { commit: made.at(-1), ...(made.length > 1 ? { commits: made } : {}) } : {};
  if (!result || typeof result !== 'object' || Array.isArray(result)) return small(result) ? { ok: true, ...versions, result } : { ok: true, ...versions };
  const out: Record<string, unknown> = { ok: true, ...versions };
  if (composition) out.composition = composition;
  let rest = result as Record<string, unknown>;
  if (isDoc(result)) {
    const { version: _v, meta: _m, elements, ...others } = result;
    rest = others;
    if (before) {
      const was = ids(before.elements as El[]),
        now = ids(elements as El[]);
      const added = [...now].filter((x) => !was.has(x)),
        removed = [...was].filter((x) => !now.has(x));
      if (added.length) out.added = added;
      if (removed.length) out.removed = removed;
    }
  }
  for (const [k, v] of Object.entries(rest)) {
    if (k === 'lint' && v && typeof v === 'object') out.lint = slimLint(v as Lint);
    else if (k === 'review' && Array.isArray(v)) out.review = v;
    // fields an element's take-back left as a later edit set them (review_change rollback): the agent decides on force
    else if (k === 'conflicts' && Array.isArray(v)) out.conflicts = v.slice(0, FEW).map(slimConflict);
    else if (small(v) && !(k in out)) out[k] = v;
  }
  return out;
}
