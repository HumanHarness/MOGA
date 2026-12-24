// A file tool's change to a composition written in TSX is read before it lands: a text the engine's reader refuses
// would leave the composition unreadable (held on its copy, not drawn, not synced), so the change is refused with
// where and why, and the file stays as it was. The agent learns it from the call's own answer, as from edit_tsx. Our
// own write and edit (files.ts) check it, and so does Claude Code's Write, Edit and MultiEdit (engines.ts, a
// PreToolUse hook); Codex's patch is read once it landed (codex-patch.ts). A change that reads but does not compile (an attribute the element does not take, a node wired
// wrong) lands, as a person's half-done edit does, and the call's answer says what the compiler refused
// (TurnInput.compiled, ops/open-chats.ts compileNote), so the agent fixes it in its next step instead of finding out
// when the turn ends (issue #1856); what a turn changed is linted, rendered, when it ends (endlint.ts).
import fs from 'node:fs';
import path from 'node:path';
import { checkTsx, parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { refused } from './claims.ts';

const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

/** The composition a path names, when it is one written in TSX (compositions/<name>.tsx in the project). */
export function tsxCompositionOf(projectDir: string, p: unknown): string | undefined {
  if (typeof p !== 'string' || !p) return undefined;
  const r = path.relative(projectDir, path.resolve(projectDir, p)).split(path.sep).join('/');
  return /^compositions\/([^/]+)\.tsx$/.exec(r)?.[1];
}

/** Why `text` cannot be the composition `name`, in words to act on; '' when it can. `then`: what came of it. */
export function tsxRefusal(name: string, text: string, then = 'so nothing changed'): string {
  const why = checkTsx(text);
  if (!why.length) {
    if (parseTsx(text).root.length) return '';
    return `compositions/${name}.tsx needs a default export with a <Composition>, ${then}. Only the person can delete a composition in the Studio.`;
  }
  const where = why.slice(0, 3).map((w) => {
    const before = text.slice(0, w.at).split('\n');
    return `- line ${before.length}, column ${before.at(-1)!.length + 1}: ${w.message} (${w.code})`;
  });
  return `compositions/${name}.tsx would not read as a composition, ${then}:\n${where.join('\n')}`;
}

/** Each element of a TSX composition's text by its id, as itself (its tag, attributes and comments, not its children). */
function ownOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (els: TsxEl[]) =>
    els.forEach(({ children, ...el }) => {
      out.set(el.id, JSON.stringify(el));
      walk(children);
    });
  walk(parseTsx(text).root);
  return out;
}

/** The element ids of a project's TSX composition, or undefined when it has none in TSX. */
export function tsxIds(projectDir: string, name: string): Set<string> | undefined {
  const file = path.join(projectDir, 'compositions', `${name}.tsx`);
  return fs.existsSync(file) ? new Set(ownOf(fs.readFileSync(file, 'utf8')).keys()) : undefined;
}

/** The ids of the elements a change from `before` to `after` adds, removes or changes in themselves (attributes,
 * comments; a change inside an element is its child's). All of `after`'s when `before` is not a composition yet. */
export function tsxChangedIds(before: string, after: string): string[] {
  const b = (() => {
    try {
      return ownOf(before);
    } catch {
      return new Map<string, string>();
    }
  })();
  const a = ownOf(after);
  return [...new Set([...a.keys(), ...b.keys()])].filter((id) => a.get(id) !== b.get(id));
}

/** Why a conversation's change to a TSX composition may not land: an element it changes is owned by another open
 * assignment of the same orchestrator (claims.ts), as MOGA's own operations are refused; '' when it may. */
export function tsxClaimRefusal(projectDir: string, chat: string | undefined, file: string, after: string): string {
  if (!chat || !tsxCompositionOf(projectDir, file)) return '';
  let before = '';
  try {
    before = fs.readFileSync(path.resolve(projectDir, file), 'utf8');
  } catch {
    // a new composition: every element in it is new
  }
  const ids = tsxChangedIds(before, after);
  return (ids.length && refused({ dir: projectDir }, chat, { elements: ids })) || '';
}

/** What Claude Code's Write, Edit or MultiEdit would leave in a TSX composition: its name and new text, or undefined
 * when the call is not one of those on a composition, or would fail by itself (an old_string not found). */
function claudeAfter(projectDir: string, tool: string, input: unknown): { name: string; text: string } | undefined {
  const a = rec(input);
  const name = tsxCompositionOf(projectDir, a.file_path);
  if (!name) return undefined;
  if (tool === 'Write') return { name, text: String(a.content ?? '') };
  const edits = tool === 'Edit' ? [a] : tool === 'MultiEdit' && Array.isArray(a.edits) ? a.edits.map(rec) : undefined;
  if (!edits) return undefined;
  let text: string;
  try {
    text = fs.readFileSync(path.resolve(projectDir, a.file_path), 'utf8');
  } catch {
    return undefined;
  }
  for (const e of edits) {
    const old = String(e.old_string ?? '');
    if (!old || !text.includes(old)) return undefined;
    text = e.replace_all ? text.split(old).join(String(e.new_string ?? '')) : text.replace(old, () => String(e.new_string ?? ''));
  }
  return { name, text };
}

/** Why Claude Code's call would break a TSX composition; '' when it would not, or is not such a call. */
export function claudeTsxRefusal(projectDir: string, tool: string, input: unknown, chat?: string): string {
  const after = claudeAfter(projectDir, tool, input);
  if (!after) return '';
  return tsxRefusal(after.name, after.text) || tsxClaimRefusal(projectDir, chat, `compositions/${after.name}.tsx`, after.text);
}
