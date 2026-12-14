// Paths for the converter wherever it runs (issue #1373): the browser has no node:path, so these are POSIX paths with
// forward slashes, a drive letter (C:/) counting as a root as / does. A caller on Windows hands its paths in with
// forward slashes. Only what the converter uses: join, resolve, relative, dirname, basename.

const rootOf = (p: string): string => /^[A-Za-z]:\//.exec(p)?.[0] ?? (p.startsWith('/') ? '/' : '');

/** A path with `.` and `..` worked out and no doubled or trailing slash ('.' for an empty relative one). */
function normalize(p: string): string {
  p = p.replace(/\\/g, '/');
  const root = rootOf(p);
  const out: string[] = [];
  for (const s of p.slice(root.length).split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') {
      if (out.length && out.at(-1) !== '..') out.pop();
      else if (!root) out.push('..');
    } else out.push(s);
  }
  return root + out.join('/') || (root ? root : '.');
}

export const join = (...ps: string[]): string => normalize(ps.filter((p) => p !== '').join('/'));

/** `ps` taken in turn from `cwd`, each absolute one starting again: an absolute path. */
export function resolveFrom(cwd: string, ...ps: string[]): string {
  let at = cwd;
  for (const p of ps) at = rootOf(p.replace(/\\/g, '/')) ? p : at + '/' + p;
  return normalize(at);
}

/** The way from one absolute path to another ('' when they are the same). */
export function relative(from: string, to: string): string {
  const a = normalize(from),
    b = normalize(to);
  if (a === b) return '';
  if (rootOf(a) !== rootOf(b)) return b;
  const xs = a.slice(rootOf(a).length).split('/').filter(Boolean),
    ys = b.slice(rootOf(b).length).split('/').filter(Boolean);
  let k = 0;
  while (k < xs.length && k < ys.length && xs[k] === ys[k]) k++;
  return [...xs.slice(k).map(() => '..'), ...ys.slice(k)].join('/');
}

export const basename = (p: string): string => normalize(p).split('/').at(-1) ?? '';

export function dirname(p: string): string {
  const n = normalize(p),
    root = rootOf(n),
    i = n.lastIndexOf('/');
  return i < root.length ? root || '.' : n.slice(0, i) || root;
}
