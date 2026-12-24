// The format a project's TSX files are written in (docs/decisions/tsx-format.md#versions), as moga.json says it,
// and which changes a synced project takes in it (docs/decisions/sync.md#formats).

/** The format a project is written in when moga.json says none (tsx-format.md#versions). */
export const FIRST_FORMAT = '1.0';
/** The format this MOGA writes. */
export const FORMAT = '4.0';

/** The format a project's moga.json (or a source package's `engine`) says its files are written in. */
export const formatOf = (said: unknown): string => (typeof said === 'string' ? said : FIRST_FORMAT);

export const major = (format: string) => Number(format.split('.')[0]);

/** Whether files that say this format are to be written in today's. */
export const behind = (said: unknown): boolean => major(formatOf(said)) < major(FORMAT);

/** Whether files that say this format were written by a newer MOGA: they are neither moved nor marked older. */
export const ahead = (said: unknown): boolean => major(formatOf(said)) > major(FORMAT);

/** The format of a project given as its files (its moga.json as read). */
export const projectFormat = (files: Record<string, unknown>): string => formatOf((files['moga.json'] as { format?: unknown } | null | undefined)?.format);

/** What a change in a project's files says here (sync-patch.ts Change). */
type Edit = { file: string; path: string[]; value?: unknown };

/** What a change was measured from: the room's project as its copy had it, by its format and revision. */
export type Made = { format: string; rev: number };

/** The format the project says once these changes are in it. */
export function formatAfter(files: Record<string, unknown>, changes: Edit[]): string {
  let said = projectFormat(files);
  for (const c of changes) {
    if (c.file !== 'moga.json' || 'order' in c) continue;
    const value = 'value' in c ? c.value : undefined;
    if (!c.path.length) said = projectFormat({ 'moga.json': value });
    else if (c.path.length === 1 && c.path[0] === 'format') said = formatOf(value);
  }
  return said;
}

/** Whether a change made from `made` can go into the project (files, at rev) as it is: measured in the project's
 * format, never taking it back to an older one, and one that raises it measured from this very revision. A copy from
 * before says nothing of it, and is taken as it was. */
export function inDate(files: Record<string, unknown>, rev: number, changes: Edit[], made: Made | undefined): boolean {
  if (!made) return true;
  const now = major(projectFormat(files));
  const then = major(formatAfter(files, changes));
  return major(made.format) === now && then >= now && (then === now || made.rev === rev);
}
