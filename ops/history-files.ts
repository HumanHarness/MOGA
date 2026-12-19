// Which of a project's files history keeps (ops/history.ts): the files it records, whether a file about to be written
// belongs in its store, and the temporary files a killed write leaves beside them (#2046).
import fs from 'node:fs';
import path from 'node:path';
import { ATOMIC_TEMP, OLD_STORE_TEMP, tempPid } from '../core/atomic-temp.ts';
import { running } from './history-lock.ts';
import { isTsxPath } from '../core/tsx-tree.ts';
import type { Project } from './project.ts';

/** The files history keeps, relative to the project. */
export function tracked(p: Project): string[] {
  const inDir = (d: string, ext: string) => {
    const abs = path.join(p.dir, d);
    return fs.existsSync(abs)
      ? fs
          .readdirSync(abs)
          .filter((f) => f.endsWith(ext))
          .map((f) => `${d}/${f}`)
      : [];
  };
  const one = (f: string) => (fs.existsSync(path.join(p.dir, f)) ? [f] : []);
  return [
    ...one('moga.json'),
    ...one('TASTE.md'),
    // the project's own tokens (moga.json "tokens"), when they are a file inside the project
    ...ownTokens(p),
    ...inDir('compositions', '.json'),
    // compositions written in TSX, in folders too, and where the graph view draws their nodes (graph.json beside each)
    ...tsxFiles(p),
    ...(fs.lstatSync(path.join(p.dir, 'pages'), { throwIfNoEntry: false })?.isDirectory() ? inDir('pages', '.html').filter((file) => pagePath(p, file)) : []),
    ...inDir('assets', '.json'),
    ...inDir('library/templates', '.json'),
    ...one('library/composition-note-addresses.json'),
    ...inDir('locales', '.json'),
    // the project's own rules written as code, and its own skills: files an agent edits with its own tools
    ...inDir('lint', '.ts'),
    ...one('lint/rules.json'),
    ...(fs.existsSync(path.join(p.dir, 'skills'))
      ? fs
          .readdirSync(path.join(p.dir, 'skills'))
          .filter((n) => fs.existsSync(path.join(p.dir, 'skills', n, 'SKILL.md')))
          .map((n) => `skills/${n}/SKILL.md`)
      : []),
    // the project's own components (components.ts): their source, the files it imports, and their props
    ...(fs.existsSync(path.join(p.dir, 'components'))
      ? (fs.readdirSync(path.join(p.dir, 'components'), { recursive: true }) as string[])
          .map((f) => `components/${f.split(path.sep).join('/')}`)
          .filter((f) => !/\/(node_modules|\.[^/]*)(\/|$)/.test(f) && !ATOMIC_TEMP.test(f) && fs.statSync(path.join(p.dir, f)).isFile())
      : []),
  ].sort();
}

// add_code writes pages/<id>.html beside the composition. Neither the folder nor the page may lead elsewhere,
// including when a link has taken its place since the version we are restoring.
export function pagePath(p: Project, file: string) {
  if (!/^pages\/[^./\\][^/\\]*\.html$/.test(file)) return false;
  const dir = fs.lstatSync(path.join(p.dir, 'pages'), { throwIfNoEntry: false });
  if (!dir) return true;
  if (!dir.isDirectory()) return false;
  const page = fs.lstatSync(path.join(p.dir, file), { throwIfNoEntry: false });
  return !page || page.isFile();
}

/** The project's compositions written in TSX (any .tsx under compositions/, as core/tsx-tree.ts isTsxPath names them) and
 * each one's graph.json. */
function tsxFiles(p: Project): string[] {
  const root = path.join(p.dir, 'compositions');
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => `compositions/${f.split(path.sep).join('/')}`)
    .filter((f) => (isTsxPath(f) || (f.endsWith('.graph.json') && f.includes('/', 'compositions/'.length))) && fs.statSync(path.join(p.dir, f)).isFile());
}

/** The project's own tokens file (moga.json "tokens"), when it lies inside the project. */
function ownTokens(p: Project, there = true): string[] {
  if (!p.config.tokens) return [];
  const rel = path.relative(p.dir, path.resolve(p.dir, p.config.tokens));
  return rel.startsWith('..') || path.isAbsolute(rel) || (there && !fs.existsSync(path.join(p.dir, rel))) ? [] : [rel.split(path.sep).join('/')];
}

/** Whether history keeps a file at this path (relative): tracked() lists the files there are, this says of one about
 * to be written whether its body belongs in the store. Only when a body is stored depends on it, never what a commit
 * records. */
export function keeps(p: Project, f: string): boolean {
  const parts = f.split('/');
  const [top] = parts;
  const one = parts.length === 2;
  if (f === 'moga.json' || f === 'TASTE.md' || ownTokens(p, false).includes(f)) return true;
  if (top === 'compositions') return (one && f.endsWith('.json')) || isTsxPath(f) || (f.endsWith('.graph.json') && f.includes('/', 'compositions/'.length));
  if (top === 'assets' || top === 'locales') return one && f.endsWith('.json');
  if (top === 'pages') return one && f.endsWith('.html') && pagePath(p, f);
  if (top === 'library') return f === 'library/composition-note-addresses.json' || (parts.length === 3 && parts[1] === 'templates' && f.endsWith('.json'));
  if (top === 'lint') return one && (f.endsWith('.ts') || f === 'lint/rules.json');
  if (top === 'skills') return parts.length === 3 && parts[2] === 'SKILL.md';
  if (top === 'components') return !/\/(node_modules|\.[^/]*)(\/|$)/.test(f) && !ATOMIC_TEMP.test(f);
  return false;
}

/** The projects this process has swept already. */
const swept = new Set<string>();
/** Removes, once per process and project, the bodies killed writes left beside the project's files and in history's
 * store (ATOMIC_TEMP; the store's older name only there), a minute old or more and of a process not running here: a
 * write in progress renames its own within milliseconds, and an operation still running keeps a file it replaced
 * aside until its commit lands (ops/history.ts around). Under the lock, and not where only this computer's tools live. */
export function sweepTemps(projectDir: string) {
  if (swept.has(projectDir)) return;
  swept.add(projectDir);
  const old = Date.now() - 60_000;
  const store = path.join(projectDir, 'history', 'objects');
  const walk = (d: string) => {
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && e.name !== '.git' && !(d === projectDir && e.name === 'out')) walk(abs);
      } else if (e.isFile() && (ATOMIC_TEMP.test(e.name) ? !running(tempPid(e.name)) : d === store && OLD_STORE_TEMP.test(e.name)))
        try {
          // an aside is a hard link to the file it keeps: its modification time is that body's, maybe old, and its
          // change time when the link was made, so its age is the later of the two (the pid alone cannot tell a
          // process running in another container, in WSL or on another computer sharing the folder)
          const st = fs.statSync(abs);
          if (Math.max(st.mtimeMs, st.ctimeMs) < old) fs.rmSync(abs, { force: true });
        } catch {
          // gone meanwhile
        }
    }
  };
  walk(projectDir);
}
