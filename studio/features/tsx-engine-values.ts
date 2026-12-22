// The engine's own values for the rows open in a TSX composition's tab (tsx-nodes.tsx): what a value written as
// keyframes or an expression is at the playhead, asked for as a list of the open rows (stage-values.ts).
import { untracked } from 'nsh';
import { valueOf } from '../../core/tsx-values.ts';
import { scoped } from '../scope';
import { playhead } from '../store';
import { valuesAt } from './stage-values';
import { layersOf } from './tsx-keys';
import { tsxState } from './tsx-open';

/** The engine's own values at a time of the open nodes' values written as keyframes or an expression, by node/attr
 * (stage-values.ts), as last answered, and the time and file revision they are for. A row reads the value at the
 * playhead from here when it is for that time and that file; until then (asked, on its way) or where the engine has
 * none (the DOM stage, a value it does not answer) it works out straight-line keyframes itself, or shows nothing. */
const engineNow = scoped<{ t: number; revision: number; open: ReadonlySet<string>; values: Record<string, unknown> } | null>(null);
/** The time, revision and open rows asked for last: a read asks once for them, as a list on screen asks for its rows. */
let asked: { t: number; revision: number; open: ReadonlySet<string> } | null = null;

function askEngine(t: number, revision: number, open: ReadonlySet<string>) {
  if (asked && asked.t === t && asked.revision === revision && asked.open === open) return;
  asked = { t, revision, open };
  const wants: { id: string; attr: string }[] = [];
  for (const l of layersOf(untracked(tsxState).tree?.root ?? []))
    for (const n of l.children)
      if (open.has(`${l.id}/${n.id}`))
        for (const [attr, src] of Object.entries(n.attrs)) {
          const k = valueOf(src).kind;
          if (k === 'keys' || k === 'source') wants.push({ id: `${l.id}/${n.id}`, attr });
        }
  if (!wants.length) return;
  const mine = asked;
  void valuesAt(wants, t).then((v) => asked === mine && engineNow.set({ t, revision, open, values: v ?? {} }));
}

/** The engine's value of node/attr at the playhead, or null while there is none for this time and file. */
export function engineValueAt(node: string, attr: string, open: ReadonlySet<string>): unknown {
  const t = playhead();
  const revision = tsxState().revision;
  const e = engineNow();
  if (!e || e.t !== t || e.revision !== revision || e.open !== open) {
    queueMicrotask(() => askEngine(t, revision, open));
    return null;
  }
  return e.values[`${node}/${attr}`] ?? null;
}
