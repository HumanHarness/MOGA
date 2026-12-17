// A file tool's change to a composition written in TSX is read before it lands: a text the engine's reader refuses
// would leave the composition unreadable (held on its copy, not drawn, not synced), so the change is refused with
// where and why, and the file stays as it was. The agent learns it from the call's own answer, as from edit_tsx. Our
// own write and edit (files.ts) check it, and so does Claude Code's Write, Edit and MultiEdit (engines.ts, a
// PreToolUse hook). A change that reads but does not compile (an attribute the element does not take, a node wired
// wrong) lands, as a person's half-done edit does, and the call's answer says what the compiler refused
// (TurnInput.compiled, ops/open-chats.ts compileNote), so the agent fixes it in its next step instead of finding out
// when the turn ends (issue #1856); what a turn changed is linted, rendered, when it ends (endlint.ts).
import fs from 'node:fs';
import path from 'node:path';
import { checkTsx } from '../ops/tsx-parse.ts';

const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

/** The composition a path names, when it is one written in TSX (compositions/<name>.tsx in the project). */
export function tsxCompositionOf(projectDir: string, p: unknown): string | undefined {
  if (typeof p !== 'string' || !p) return undefined;
  const r = path.relative(projectDir, path.resolve(projectDir, p)).split(path.sep).join('/');
  return /^compositions\/([^/]+)\.tsx$/.exec(r)?.[1];
}

/** Why `text` cannot be the composition `name`, in words to act on; '' when it can. */
export function tsxRefusal(name: string, text: string): string {
  const why = checkTsx(text);
  if (!why.length) return '';
  const where = why.slice(0, 3).map((w) => {
    const before = text.slice(0, w.at).split('\n');
    return `- line ${before.length}, column ${before.at(-1)!.length + 1}: ${w.message} (${w.code})`;
  });
  return `compositions/${name}.tsx would not read as a composition, so nothing changed:\n${where.join('\n')}`;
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
export function claudeTsxRefusal(projectDir: string, tool: string, input: unknown): string {
  const after = claudeAfter(projectDir, tool, input);
  return after ? tsxRefusal(after.name, after.text) : '';
}
