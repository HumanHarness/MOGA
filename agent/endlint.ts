// A turn's change is checked once, when the turn ends (DP8): lint renders what the turn changed (overflow, overlap,
// safe area: what an edit's own quick check cannot see) and the errors on what it touched go back to the agent, so a
// change made over several steps is judged whole. Every engine does it: the api loop between its requests
// (api-chat.ts), Claude Code and Codex with a follow-up turn in the same session (engines.ts).
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

/** Operations that change a composition: a turn that ran one is linted at its end. */
export const EDITS =
  /^(edit_elements|link_value|set_|patch_|put_composition|add_|new_composition|move_|look_at|stagger_|nest_|use_template|restore|undo|redo|remove|cut$|split_element$|slip_elements$|separate_audio$|convert_text$|bake_control$)/;
/** A call that can finish the request with its reply (REPLY in toolset.ts): an operation that changes a composition,
 * or a write of the agent's file tools (the composition's file, issue #1856). */
export const endsWith = (name: string) => EDITS.test(name) || /^(write|edit)$/.test(name);
/** How many times a turn's end lint sends errors back before the turn ends anyway. */
export const LINT_ROUNDS = 2;
/** What a turn changed since its last lint: composition → the layers its edits named (null: any). */
export type Touched = Map<string, Set<string> | null>;
type Issue = { rule: string; severity: string; element?: string; layer?: string; message?: string; fix?: string };

/** The layers a call names (one, or a batch's), or null when it may touch any. */
function layersOf(name: string, input: unknown): string[] | null {
  const i = rec(input);
  // align and distribute move what they name, measured: any element
  if (i.align || i.distribute) return null;
  // look_at reads its subjects. With no explicit id the active camera is known only at execution.
  if (name === 'look_at' || name === 'move_camera') return typeof i.camera === 'string' ? [i.camera] : null;
  const one = i.element ?? i.layer;
  if (typeof one === 'string') return [one];
  const many = i.elements ?? i.layers;
  if (Array.isArray(many)) return many.map((l) => String(rec(l).element ?? rec(l).layer));
  return null;
}

/** File tools that write: ours (files.ts) and Claude Code's, which name the file by path or file_path. */
const FILE_WRITES = /^(write|edit|Write|Edit|MultiEdit)$/;

/** Notes what a call changed; true when it changed a composition. A file tool's change to a composition written in
 * TSX may touch any of its elements. */
export function touch(touched: Touched, name: string, input: unknown, affected?: (file: string) => string[]): boolean {
  const args = rec(input);
  if (name === 'run') {
    const calls = Array.isArray(args.calls) ? args.calls : [args];
    let changed = false;
    for (const step of calls) if (typeof step?.name === 'string' && step.name !== 'run') changed = touch(touched, step.name, step.input, affected) || changed;
    return changed;
  }
  function include(file: string) {
    if (!affected) return false;
    try {
      const names = affected(file);
      for (const id of names) touched.set(id, null);
      return names.length > 0;
    } catch {
      // Preserve the direct check even when the import graph is unreadable.
      return false;
    }
  }
  if (FILE_WRITES.test(name)) {
    const file = rec(input).path ?? rec(input).file_path;
    const c = typeof file === 'string' ? /(?:^|[\\/])compositions[\\/]([^\\/]+)\.tsx$/.exec(file)?.[1] : undefined;
    const others = typeof file === 'string' && include(file);
    if (!c) return others;
    touched.set(c, null);
    return true;
  }
  const c = args.composition ?? (typeof args.path === 'string' ? /^compositions\/([^/]+)\.tsx$/.exec(args.path)?.[1] : undefined);
  if (!EDITS.test(name) || typeof c !== 'string') return false;
  include('compositions/' + c + '.tsx');
  const ls = /^(cut|split_element|separate_audio|nest_elements|slip_elements|bake_control|convert_text)$/.test(name) ? null : layersOf(name, input);
  if (name === 'nest_elements' && typeof args.name === 'string') touched.set(args.name, null);
  const had = touched.get(c);
  touched.set(c, had === null || ls === null ? null : new Set([...(had ?? []), ...ls]));
  return true;
}

/** Lints what was touched, rendered, and says the errors on it as a message to the agent ('' when there are none). */
export async function lintReport(call: (name: string, input: unknown) => Promise<{ text: string }>, touched: Touched): Promise<string> {
  const out: string[] = [];
  let errorsFound = false;
  for (const [composition, layers] of touched) {
    const r = await call('lint', { composition, render: true }).catch(() => undefined);
    let issues: Issue[] = [];
    try {
      const checked = JSON.parse(r?.text ?? 'null');
      if (!checked || !Array.isArray(checked.issues)) throw Error('missing lint results');
      issues = checked.issues;
    } catch {
      out.push('Lint unavailable on ' + composition + '. Check manually before claiming it passed.');
      continue;
    }
    const at = (x: Issue) => x.element ?? x.layer;
    const errors = issues.filter((x) => x.severity === 'error' && (!layers || !at(x) || layers.has(at(x)!)));
    if (!errors.length) continue;
    errorsFound = true;
    out.push(
      `<lint composition="${composition}" errors="${errors.length}">`,
      ...errors.slice(0, 8).map((x) => `- ${x.rule}${at(x) ? ` on ${at(x)}` : ''}: ${x.message ?? ''}${x.fix ? ` (${x.fix})` : ''}`),
      '</lint>',
    );
  }
  return errorsFound ? `${out.join('\n')}\nLint of what you changed found these errors. Fix them, then reply again.` : out.join('\n');
}
