// The order the library lists its items in: as the project keeps them (kind by kind), or by name, length, when an
// item was made or when it last changed, either way round. Times come from the files an item is kept in, so the
// library shows what the project folder shows; an item with no file of its own (a template, a token) goes last.
import fs from 'node:fs';
import path from 'node:path';

import type { Sort, Order } from '../core/library.ts';
import { probeMedia, readAhead, UnreadableMedia } from './media-read.ts';
import { transcribedPaths } from './transcripts.ts';
export { SORT_INPUT, SORTS, type Sort, type Order } from '../core/library.ts';

type Sortable = {
  kind: string;
  name: string;
  title: string;
  media?: string;
  duration?: number;
  transcript?: true;
  created?: number;
  modified?: number;
  project?: unknown;
  inline?: { composition: string };
};

/** The file or folder an item is kept in, if it has one in this project. */
function fileOf(dir: string, r: Sortable): string | undefined {
  if (r.project) return undefined;
  const at = (...p: string[]) => {
    const f = path.resolve(dir, ...p);
    return fs.existsSync(f) ? f : undefined;
  };
  switch (r.kind) {
    case 'composition':
      return at('compositions', (r.inline?.composition ?? r.name) + '.json');
    case 'asset':
      return at('assets', r.name + '.json');
    case 'component':
      return at('components', r.name);
    case 'reference':
    case 'media':
      return at(r.name);
    case 'site':
      return at('sites', r.name);
    case 'document':
      return at('documents', r.name);
    case 'skill':
      return at('skills', r.name, 'SKILL.md');
    case 'rule':
      return at('lint', r.name + '.ts');
    default:
      return undefined;
  }
}

/** When a file or folder was made and last changed (ms): a folder changed when anything in it last did. Where the
 * file system keeps no birth time, it was made when it last changed. */
function timesOf(f: string): { created: number; modified: number } {
  const st = fs.statSync(f);
  let modified = st.mtimeMs;
  if (st.isDirectory())
    for (const e of fs.readdirSync(f, { recursive: true, withFileTypes: true }))
      if (e.isFile()) modified = Math.max(modified, fs.statSync(path.join(e.parentPath, e.name)).mtimeMs);
  const born = st.birthtimeMs > 0 ? st.birthtimeMs : Math.min(st.mtimeMs, st.ctimeMs);
  return {
    created: Math.round(Math.min(born, modified)),
    modified: Math.round(modified),
  };
}

const heard = new Map<string, { mtime: number; duration?: number }>();
/** How long a sound is (s), read once and kept until the file changes. */
function soundLength(f: string): number | undefined {
  const mtime = fs.statSync(f).mtimeMs;
  const hit = heard.get(f);
  if (hit?.mtime === mtime) return hit.duration;
  let duration: number | undefined;
  try {
    duration = probeMedia(f).duration;
  } catch (e) {
    // no memory, or no ffprobe, for now: asked again next time
    if (!(e instanceof UnreadableMedia)) return undefined;
    // unreadable: no length
  }
  heard.set(f, { mtime, duration });
  return duration;
}

const words = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** Gives each row its times (a sound its length too, and a file whose words are written down a mark), then puts the rows in the order asked for. */
export async function sortRows<T extends Sortable>(rows: T[], dir: string, sort: Sort = 'default', order?: Order): Promise<T[]> {
  const sound = (r: T) => r.kind === 'media' && r.media === 'audio' && r.duration === undefined;
  await readAhead(rows.filter(sound).flatMap((r) => fileOf(dir, r) ?? []));
  const written = transcribedPaths(dir);
  for (const r of rows) {
    if (!r.project && (r.kind === 'media' || r.kind === 'reference') && written.has(r.name)) r.transcript = true;
    const f = fileOf(dir, r);
    if (!f) continue;
    Object.assign(r, timesOf(f));
    if (sound(r)) {
      const d = soundLength(f);
      if (d !== undefined) r.duration = d;
    }
  }
  if (sort === 'default') return order === 'desc' ? [...rows].reverse() : rows;
  const dir_ = (order ?? (sort === 'created' || sort === 'modified' ? 'desc' : 'asc')) === 'desc' ? -1 : 1;
  const key = (r: T) => (sort === 'name' ? r.title : r[sort]);
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    const by = typeof x === 'string' ? words.compare(x, y as string) : (x as number) - (y as number);
    return by * dir_ || words.compare(a.title, b.title);
  });
}
