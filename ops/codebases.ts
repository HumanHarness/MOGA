// Codebases (DP1.3): the product's own source, linked where it is on disk (moga.json "codebases", never copied), so a
// video can be built from the product's real components and design tokens instead of a look-alike. A person links a
// folder once; then @ reaches any file in it, and the agent reads what it needs (code_files, read_code).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';

/** url: the Git remote it was cloned from (into the MOGA home), when it came from one. */
export type Codebase = { name: string; path: string; url?: string };
/** What a file is for, as far as a video is concerned: the product's look (tokens, styles), its parts (components), or other code. */
export type CodeRole = 'tokens' | 'component' | 'style' | 'code' | 'doc';
/** A file, or (folder: true) a folder of files, in a codebase. */
export type CodeFile = { codebase: string; path: string; role: CodeRole; bytes: number; folder?: boolean; files?: number };

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Folders that hold what was built or installed, not what was written. */
const SKIP = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.expo',
  'coverage',
  'Pods',
  'DerivedData',
  '.gradle',
  'target',
  '__pycache__',
  '.venv',
  'venv',
]);
const CODE = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro',
  '.css', '.scss', '.sass', '.less', '.styl',
  '.html', '.json', '.yaml', '.yml', '.toml',
  '.swift', '.kt', '.java', '.dart', '.py', '.go', '.rs', '.rb', '.php', '.cs', '.m', '.mm', '.h', '.c', '.cc', '.cpp',
  '.md', '.mdx', '.svg',
]); // prettier-ignore
const STYLE = new Set(['.css', '.scss', '.sass', '.less', '.styl']);
const UI = new Set(['.tsx', '.jsx', '.vue', '.svelte', '.astro', '.swift', '.kt', '.dart']);
/** Files past this many are not listed: a link is for a product's source, not a disk. */
const MAX_FILES = 50_000;
/** What read_code returns at most, and what a mention carries inline. */
export const READ_LIMIT = 256 * 1024;

export function roleOf(rel: string): CodeRole {
  const base = path.basename(rel);
  const ext = path.extname(base).toLowerCase();
  const lower = rel.toLowerCase();
  if (ext === '.md' || ext === '.mdx') return 'doc';
  if (
    /(^|[/._-])(tokens?|theme|themes|colou?rs?|palette|design-?system|variables|tailwind\.config|radii|typography|spacing)([/._-]|$)/.test(lower) &&
    !/(^|\/)(tests?|__tests__|fixtures?)\//.test(lower)
  )
    return 'tokens';
  if (STYLE.has(ext)) return 'style';
  if (UI.has(ext) && (/(^|\/)(components?|ui|views?|screens?|widgets?|pages?)\//.test(lower) || /^[A-Z]/.test(base))) return 'component';
  return 'code';
}

/** A Git remote MOGA may clone: https, ssh or git@host:path, never something git would read as an option. */
export const isGitUrl = (u: string) => /^(https?:\/\/|ssh:\/\/|git@)[^\s]+$/.test(u) && !u.startsWith('-');
/** Where a cloned codebase lives: in the MOGA home, beside the projects list, so a project's folder stays its own. */
export const cloneDir = (name: string) => path.join(home(), 'codebases', name);
/** Clones a remote (shallow), or brings an earlier clone of it up to date. */
export function cloneRepo(url: string, dir: string) {
  if (!isGitUrl(url)) throw new Error(`not a Git remote: "${url}" (https://…, ssh://… or git@host:path)`);
  const git = (args: string[]) => {
    const r = spawnSync('git', args, { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 300_000 });
    if (r.status !== 0) throw new Error(`git ${args[0] === '-C' ? args[2] : args[0]}: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`);
    return r.stdout.trim();
  };
  if (fs.existsSync(path.join(dir, '.git'))) {
    if (git(['-C', dir, 'remote', 'get-url', 'origin']) !== url) throw new Error(`${dir} holds a clone of another remote`);
    git(['-C', dir, 'pull', '--ff-only', '--depth', '1']);
  } else {
    if (fs.existsSync(dir)) throw new Error(`${dir} exists and is not a clone`);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    git(['clone', '--depth', '1', '--', url, dir]);
  }
}
/** A name for a remote: its repository's name. */
export const repoName = (url: string) =>
  url
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
    .split(/[/:]/)
    .pop() || 'repo';

export function codebases(cfg: { codebases?: Codebase[] }): Codebase[] {
  return cfg.codebases ?? [];
}

export function checkCodebaseName(n: string) {
  if (!NAME.test(n || '')) throw new Error(`invalid codebase name "${n}" (letters, digits, _ and -)`);
}

/** A name for a folder: its own name, made safe, and unique among the ones linked already. */
export function nameFor(dir: string, taken: string[]): string {
  const stem =
    path
      .basename(dir)
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '')
      .slice(0, 48) || 'code';
  const start = /^[A-Za-z0-9]/.test(stem) ? stem : 'code-' + stem;
  let n = start;
  for (let k = 2; taken.includes(n); k++) n = `${start}-${k}`;
  return n;
}

const listed = new Map<string, { at: number; files: { path: string; bytes: number }[] }>();

/** Every source file of a codebase, relative to its folder: what git tracks and would track (ignores honoured) in a
 * repository, otherwise a walk that leaves out installed and built folders. Cached for a few seconds, since @ asks on
 * every key. */
export function sourceFiles(dir: string): { path: string; bytes: number }[] {
  const hit = listed.get(dir);
  if (hit && Date.now() - hit.at < 5000) return hit.files;
  let rels: string[] | null = null;
  if (fs.existsSync(path.join(dir, '.git'))) {
    const r = spawnSync('git', ['-C', dir, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (r.status === 0) rels = r.stdout.split('\0').filter(Boolean);
  }
  if (!rels) {
    rels = [];
    const walk = (d: string, rel: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (rels!.length >= MAX_FILES) return;
        if (e.name.startsWith('.') && e.name !== '.storybook') continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!SKIP.has(e.name)) walk(path.join(d, e.name), r);
        } else if (e.isFile()) rels!.push(r);
      }
    };
    walk(dir, '');
  }
  const files: { path: string; bytes: number }[] = [];
  for (const r of rels) {
    if (files.length >= MAX_FILES) break;
    if (!CODE.has(path.extname(r).toLowerCase())) continue;
    if (r.split('/').some((p) => SKIP.has(p))) continue;
    let bytes = 0;
    try {
      bytes = fs.statSync(path.join(dir, r)).size;
    } catch {
      continue; // listed by git but deleted
    }
    files.push({ path: r, bytes });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  listed.set(dir, { at: Date.now(), files });
  return files;
}

/** Where a path of a codebase is on disk, kept inside it. */
export function inside(cb: Codebase, rel: string): string {
  const root = path.resolve(cb.path);
  const f = path.resolve(root, rel);
  if (f !== root && !f.startsWith(root + path.sep)) throw new Error(`"${rel}" is outside codebase ${cb.name}`);
  return f;
}
/** The source files under a folder of a codebase ("" is all of it). */
export const filesUnder = (cb: Codebase, dir: string) => sourceFiles(cb.path).filter((f) => !dir || f.path.startsWith(dir.replace(/\/+$/, '') + '/'));
/** The file a mention or read_code names, kept inside its codebase. */
export function codeFile(cb: Codebase, rel: string): string {
  const f = inside(cb, rel);
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Error(`no file "${rel}" in codebase ${cb.name}`);
  return f;
}

/** "name/some/file.tsx" (how @ and chat_send name a file) split into its codebase and its path. */
export function splitCodeId(all: Codebase[], id: string): { codebase: Codebase; path: string } {
  const k = id.indexOf('/');
  const name = k < 0 ? id : id.slice(0, k);
  const cb = all.find((c) => c.name === name);
  if (!cb) throw new Error(`no codebase "${name}" (list_codebases)`);
  return { codebase: cb, path: k < 0 ? '' : id.slice(k + 1) };
}

/** Lines of a file, numbered, from line `from` to `to` (1-based, inclusive), cut at READ_LIMIT. */
export function readCode(cb: Codebase, rel: string, from = 1, to?: number) {
  const f = codeFile(cb, rel);
  const all = fs.readFileSync(f, 'utf8').split('\n');
  const start = Math.max(1, from);
  const end = Math.min(all.length, to ?? all.length);
  let text = '';
  let k = start;
  for (; k <= end; k++) {
    const line = all[k - 1];
    if (text.length + line.length + 1 > READ_LIMIT) break;
    text += line + '\n';
  }
  const last = k - 1;
  return {
    codebase: cb.name,
    path: rel,
    file: f,
    role: roleOf(rel),
    lines: all.length,
    from: start,
    to: last,
    ...(last < end ? { cut: `stopped at line ${last} (${READ_LIMIT / 1024} KB); read on with from=${last + 1}` } : {}),
    text,
  };
}

/** What a codebase holds, for a person and for the agent: how many files, and the ones that carry the look. */
export type CodebaseSummary = Codebase & { missing?: boolean; branch?: string; files: number; tokens: string[]; components: number; styles: number };
export function summarize(cb: Codebase): CodebaseSummary {
  if (!fs.existsSync(cb.path)) return { ...cb, missing: true, files: 0, tokens: [], components: 0, styles: 0 };
  const files = sourceFiles(cb.path);
  const roles = files.map((f) => roleOf(f.path));
  const git = fs.existsSync(path.join(cb.path, '.git'))
    ? spawnSync('git', ['-C', cb.path, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
    : '';
  return {
    ...cb,
    files: files.length,
    ...(git ? { branch: git } : {}),
    tokens: files
      .filter((_, k) => roles[k] === 'tokens')
      .map((f) => f.path)
      .slice(0, 40),
    components: roles.filter((r) => r === 'component').length,
    styles: roles.filter((r) => r === 'style').length,
  };
}

/** Files of the linked codebases whose path has every word of q (or a fuzzy run of its letters), the look first:
 * tokens, then components, then styles, then the rest; shorter and closer matches before longer ones. */
export function findCode(all: Codebase[], i: { codebase?: string; q?: string; role?: CodeRole; limit?: number }): CodeFile[] {
  const words = (i.q ?? '')
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const order: Record<CodeRole, number> = { tokens: 0, component: 1, style: 2, code: 3, doc: 4 };
  const out: (CodeFile & { score: number })[] = [];
  for (const cb of all) {
    if (i.codebase && cb.name !== i.codebase) continue;
    if (!fs.existsSync(cb.path)) continue;
    for (const f of sourceFiles(cb.path)) {
      const role = roleOf(f.path);
      if (i.role && role !== i.role) continue;
      const hay = `${cb.name}/${f.path}`.toLowerCase();
      const base = path.basename(f.path).toLowerCase();
      let score = order[role];
      let ok = true;
      for (const w of words) {
        if (base.startsWith(w)) score -= 3;
        else if (base.includes(w)) score -= 2;
        else if (hay.includes(w)) score -= 1;
        else if (fuzzy(base, w)) score += 0.5;
        else {
          ok = false;
          break;
        }
      }
      if (ok) out.push({ codebase: cb.name, path: f.path, role, bytes: f.bytes, score: score + f.path.length / 1000 });
    }
    // folders too: @ a whole folder of components ("components", "ui/chat")
    if (words.length && !i.role) {
      const dirs = new Map<string, number>();
      for (const f of sourceFiles(cb.path))
        for (let k = f.path.indexOf('/'); k > 0; k = f.path.indexOf('/', k + 1)) dirs.set(f.path.slice(0, k), (dirs.get(f.path.slice(0, k)) ?? 0) + 1);
      for (const [d, n] of dirs) {
        const base = path.basename(d).toLowerCase();
        const hay = `${cb.name}/${d}`.toLowerCase();
        let score = 1.5;
        let ok = true;
        for (const w of words) {
          if (base === w) score -= 4;
          else if (base.startsWith(w)) score -= 3;
          else if (hay.includes(w)) score -= 1;
          else {
            ok = false;
            break;
          }
        }
        if (ok) out.push({ codebase: cb.name, path: d, role: 'code', bytes: 0, folder: true, files: n, score: score + d.length / 1000 });
      }
    }
  }
  return out
    .sort((a, b) => a.score - b.score)
    .slice(0, i.limit ?? 30)
    .map(({ score: _s, ...f }) => f);
}
/** Every letter of w in s, in order: "btn" finds "button.tsx". */
const fuzzy = (s: string, w: string) => {
  let k = 0;
  for (const ch of s) if (ch === w[k]) k++;
  return k === w.length;
};
