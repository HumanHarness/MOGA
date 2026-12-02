// A turn's change is checked once, when the turn ends (DP8): lint renders what the turn changed (overflow, overlap,
// safe area: what an edit's own quick check cannot see) and the errors on what it touched go back to the agent, so a
// change made over several steps is judged whole. Every engine does it: the api loop between its requests
// (api-chat.ts), Claude Code and Codex with a follow-up turn in the same session (engines.ts).
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

/** Operations that change a composition: a turn that ran one is linted at its end. */
export const EDITS = /^(set_|patch_|put_composition|add_|new_composition|move_|stagger_|nest_|use_template|restore|undo|redo|remove)/;
/** How many times a turn's end lint sends errors back before the turn ends anyway. */
export const LINT_ROUNDS = 2;
/** What a turn changed since its last lint: composition → the layers its edits named (null: any). */
export type Touched = Map<string, Set<string> | null>;
type Issue = { rule: string; severity: string; layer?: string; scene?: string; message?: string; fix?: string };

/** The layers a call names (one, or a batch's), or null when it may touch any. */
function layersOf(input: unknown): string[] | null {
  const i = rec(input);
  if (typeof i.layer === 'string') return [i.layer];
  if (Array.isArray(i.layers)) return i.layers.map((l) => String(rec(l).layer));
  return null;
}

/** Notes what a call changed; true when it changed a composition. */
export function touch(touched: Touched, name: string, input: unknown): boolean {
  const c = rec(input).composition;
  if (!EDITS.test(name) || typeof c !== 'string') return false;
  const ls = layersOf(input);
  const had = touched.get(c);
  touched.set(c, had === null || ls === null ? null : new Set([...(had ?? []), ...ls]));
  return true;
}

/** Lints what was touched, rendered, and says the errors on it as a message to the agent ('' when there are none). */
export async function lintReport(call: (name: string, input: unknown) => Promise<{ text: string }>, touched: Touched): Promise<string> {
  const out: string[] = [];
  for (const [composition, layers] of touched) {
    const r = await call('lint', { composition, render: true }).catch(() => undefined);
    let issues: Issue[] = [];
    try {
      issues = (JSON.parse(r?.text ?? '{}').issues ?? []) as Issue[];
    } catch {
      continue;
    }
    const errors = issues.filter((x) => x.severity === 'error' && (!layers || !x.layer || layers.has(x.layer)));
    if (!errors.length) continue;
    out.push(
      `<lint composition="${composition}" errors="${errors.length}">`,
      ...errors
        .slice(0, 8)
        .map((x) => `- ${x.rule}${x.layer ? ` on ${x.scene ? x.scene + '/' : ''}${x.layer}` : ''}: ${x.message ?? ''}${x.fix ? ` (${x.fix})` : ''}`),
      '</lint>',
    );
  }
  return out.length ? `${out.join('\n')}\nLint of what you changed found these errors. Fix them, then reply again.` : '';
}
