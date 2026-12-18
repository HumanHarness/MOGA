import { affectedCompositions, changedRules } from './tsx-rules.ts';
// A project's conversations as MOGA opens them: their agent's file writes are checked as MOGA's operations check
// theirs, against what the compiler refuses in a composition written and the feedback and refs a write names
// (agent/turn.ts WriteChecks). The conversations do not import the compiler or the registry's refs (those depend on
// them), so whoever opens them hands them in.
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { REPO, type Project } from './project.ts';
import { compileTsx } from './tsx-compile.ts';
import { checkChangeRefs } from './registry/change-refs.ts';

export function openChats(project: Project, repo = REPO): Chats {
  const chats: Chats = new Chats(project, repo, {
    compiled: compileNote,
    affected: (dir, file) => {
      const rel = path.relative(dir, path.resolve(dir, file)).split(path.sep).join('/');
      if (rel.startsWith('../') || path.isAbsolute(rel)) return [];
      return affectedCompositions(dir, [rel]).map((name) => path.basename(name, '.tsx'));
    },
    refs: (w) => checkChangeRefs({ project, chats }, w),
  });
  return chats;
}

/** The compile errors of the TSX composition at `p` (compositions/<name>.tsx in the project, relative or absolute), as
 * lines an agent acts on, followed on success by any project rule changes. A conversation's file write answers
 * with them so the agent fixes the composition in its next step. */
export async function compileNote(dir: string, p: string, before?: string): Promise<string> {
  const rel = path.relative(dir, path.resolve(dir, p)).split(path.sep).join('/');
  if (rel.startsWith('../') || path.isAbsolute(rel)) return '';
  if (!/^compositions\/[^/]+\.tsx$/.test(rel)) return changedRules(dir, [rel], before);
  const errors = (await compileTsx(dir, rel)).diagnostics.filter((d) => d.severity === 'error');
  if (!errors.length) return changedRules(dir, [rel], before);
  const lines = errors.slice(0, 5).map((d) => `- line ${d.line}, column ${d.column}: ${d.message}${d.expected ? ` (write: ${d.expected})` : ''}`);
  const more = errors.length > 5 ? `\n- and ${errors.length - 5} more` : '';
  return `${rel} was written but does not compile; fix:\n${lines.join('\n')}${more}`;
}
