// Kinds search answers alone, each from one source (ops/registry.ts searchRows): the anonymous participants working on
// the project, and the project's branches the person made, which an agent pins in link { compare } (issue #2043).
import type { Context } from '../context.ts';
import type { In, Operation } from '../operation.ts';
import { listBranches } from './branch-store.ts';

/** What search answers for kind participant or branch, or undefined for any other kind. */
export function searchAlone(ctx: Context, asked: string[], i: In, presence: Operation): unknown {
  if (asked.includes('participant')) {
    if (asked.length !== 1 || Object.keys(i).some((k) => !['kind', 'limit'].includes(k))) throw new Error('Ask for kind participant alone.');
    // Always use the public, anonymous view, even outside MCP.
    return presence.run({ ...ctx, surface: 'mcp' }, {});
  }
  if (asked.includes('branch')) {
    // read-only: name, base, head and the project-relative paths each changes; nothing about who made them or where.
    // Rows, as the other kinds answer: limit keeps the first, and search pages them with cursor (search-page.ts)
    if (asked.length !== 1 || Object.keys(i).some((k) => !['kind', 'composition', 'limit', 'cursor'].includes(k)))
      throw new Error('Ask for kind branch alone, with an optional composition.');
    const rows = listBranches(ctx.project, i.composition).branches.map((b) => ({ kind: 'branch', ...b }));
    return i.limit ? rows.slice(0, i.limit) : rows;
  }
  return undefined;
}
