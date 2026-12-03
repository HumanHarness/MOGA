// The order the library lists its items in: as the project keeps them (kind by kind), or by name, length, when an
// item was made or when it last changed, either way round. Times come from the files an item is kept in, so the
// library shows what the project folder shows; an item with no file of its own (a template, a token) goes last.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const SORTS = ['default', 'name', 'duration', 'created', 'modified'] as const;
export type Sort = (typeof SORTS)[number];
export type Order = 'asc' | 'desc';

/** browse's sort and order, as its input schema says them. */
export const SORT_INPUT = {
  sort: {
    enum: [...SORTS],
    default: 'default',
    description:
      'default: kind by kind, as the project keeps them; name; duration (a composition, video or sound); created; modified (when its file last changed). Items without that value go last.',
  },
  order: {
    enum: ['asc', 'desc'],
    description: 'asc or desc; name is A→Z, duration shortest first and times newest first unless said',
  },
};

type Sortable = {
  kind: string;
  name: string;
  title: string;
  media?: string;
  duration?: number;
  created?: number;
  modified?: number;
  project?: unknown;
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
      return at('compositions', r.name + '.json');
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
/** How long a sound is (s), read with ffprobe and kept until the file changes. */
function soundLength(f: string): number | undefined {
  const mtime = fs.statSync(f).mtimeMs;
  const hit = heard.get(f);
  if (hit?.mtime === mtime) return hit.duration;
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]);
  const d = r.status === 0 ? Number(r.stdout.toString().trim()) : NaN;
  const duration = Number.isFinite(d) && d > 0 ? +d.toFixed(3) : undefined;
  heard.set(f, { mtime, duration });
  return duration;
}

const words = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** Gives each row its times (and a sound its length), then puts the rows in the order asked for. */
export function sortRows<T extends Sortable>(rows: T[], dir: string, sort: Sort = 'default', order?: Order): T[] {
  for (const r of rows) {
    const f = fileOf(dir, r);
    if (!f) continue;
    Object.assign(r, timesOf(f));
    if (r.kind === 'media' && r.media === 'audio' && r.duration === undefined) {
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
