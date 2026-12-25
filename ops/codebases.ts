// Codebases (DP1.3): the product's own source, linked where it is on disk (moga.json "codebases", never copied), so a
// video can be built from the product's real components and design tokens instead of a look-alike. A person links a
// folder once; then @ reaches any file or folder in it, and the agent reads what it needs with its own file tools.
// A browser gives a page the files of the folder a person picks, not where it is: there the source is copied into the
// project's own .moga/code/, which stays on this device (never synced, packed or in the history) and goes with the
// project; picking the folder again brings the copy up to date.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { builtFolder, COPY_FILE_MAX, COPY_MAX, hiddenName, MAX_FILES, sourcePath } from '../core/codebase-files.ts';
import type { Codebase, CodebaseSummary } from '../core/library.ts';
import type { Project } from './project.ts';
import { runBeside } from './run-beside.ts';
import { writeFileAtomic } from './write-atomic.ts';
export type { Codebase, CodebaseSummary } from '../core/library.ts';
/** What a file is for, as far as a video is concerned: the product's look (tokens, styles), its parts (components), or other code. */
export type CodeRole = 'tokens' | 'component' | 'style' | 'code' | 'doc';
/** A file, or (folder: true) a folder of files, in a codebase. */
export type CodeFile = { codebase: string; path: string; role: CodeRole; bytes: number; folder?: boolean; files?: number };

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const STYLE = new Set(['.css', '.scss', '.sass', '.less', '.styl']);
const UI = new Set(['.tsx', '.jsx', '.vue', '.svelte', '.astro', '.swift', '.kt', '.dart']);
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

/** A project's codebases, each with where its folder is on this computer. */
export function codebases(p: Project): Codebase[] {
  return ((p.config.codebases ?? []) as Codebase[]).map((c) => ({ ...c, path: path.resolve(p.dir, c.path) }));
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
export async function sourceFiles(dir: string): Promise<{ path: string; bytes: number }[]> {
  const hit = listed.get(dir);
  if (hit && Date.now() - hit.at < 5000) return hit.files;
  const r = fs.existsSync(path.join(dir, '.git')) ? await runBeside('git', tracked(dir)) : undefined;
  return listing(dir, r?.status === 0 ? r.stdout.toString() : undefined);
}
const tracked = (dir: string) => ['-C', dir, 'ls-files', '-co', '--exclude-standard', '-z'];

/** sourceFiles as last listed, for the words of a chat's message, which are put together in one go. @ listed them just
 * before; only an old message's codebase, not listed since MOGA started, is listed here and holds up this thread. */
function sourceFilesNow(dir: string): { path: string; bytes: number }[] {
  const hit = listed.get(dir);
  if (hit) return hit.files;
  const r = fs.existsSync(path.join(dir, '.git')) ? spawnSync('git', tracked(dir), { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }) : undefined;
  return listing(dir, r?.status === 0 ? r.stdout : undefined);
}

/** The source files among those git named (NUL between them), or, without git, among all of the folder's. */
function listing(dir: string, git: string | undefined): { path: string; bytes: number }[] {
  let rels = git?.split('\0').filter(Boolean);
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
        if (hiddenName(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!builtFolder(e.name)) walk(path.join(d, e.name), r);
        } else if (e.isFile()) rels!.push(r);
      }
    };
    walk(dir, '');
  }
  const files: { path: string; bytes: number }[] = [];
  for (const r of rels) {
    if (files.length >= MAX_FILES) break;
    if (!sourcePath(r)) continue;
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
/** "name/some/file.tsx" (how @ and chat_send name a file or folder) split into its codebase and its path. */
export function splitCodeId(all: Codebase[], id: string): { codebase: Codebase; path: string } {
  const k = id.indexOf('/');
  const name = k < 0 ? id : id.slice(0, k);
  const cb = all.find((c) => c.name === name);
  if (!cb) throw new Error(`no codebase "${name}" (list_codebases)`);
  return { codebase: cb, path: k < 0 ? '' : id.slice(k + 1) };
}

export async function summarize(cb: Codebase): Promise<CodebaseSummary> {
  if (!fs.existsSync(cb.path)) return { ...cb, missing: true, files: 0, tokens: [], components: 0, styles: 0 };
  const git = fs.existsSync(path.join(cb.path, '.git'))
    ? (await runBeside('git', ['-C', cb.path, 'rev-parse', '--abbrev-ref', 'HEAD'])).stdout.toString().trim()
    : '';
  return { ...cb, ...holds(await sourceFiles(cb.path)), ...(git ? { branch: git } : {}) };
}

/** What a mention of a codebase says it holds. */
export const mentioned = (cb: Codebase) => ({ ...cb, ...holds(sourceFilesNow(cb.path)) });

function holds(files: { path: string }[]): Pick<CodebaseSummary, 'files' | 'tokens' | 'components' | 'styles'> {
  const roles = files.map((f) => roleOf(f.path));
  return {
    files: files.length,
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
export async function findCode(all: Codebase[], i: { codebase?: string; q?: string; role?: CodeRole; limit?: number }): Promise<CodeFile[]> {
  const words = (i.q ?? '')
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const order: Record<CodeRole, number> = { tokens: 0, component: 1, style: 2, code: 3, doc: 4 };
  const out: (CodeFile & { score: number })[] = [];
  for (const cb of all) {
    if (i.codebase && cb.name !== i.codebase) continue;
    if (!fs.existsSync(cb.path)) continue;
    for (const f of await sourceFiles(cb.path)) {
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
      for (const f of await sourceFiles(cb.path))
        for (let k = f.path.indexOf('/'); k > 0; k = f.path.indexOf('/', k + 1)) dirs.set(f.path.slice(0, k), (dirs.get(f.path.slice(0, k)) ?? 0) + 1);
      for (const [d, n] of dirs) {
        const base = path.basename(d).toLowerCase();
        const hay = `${cb.name}/${d}`.toLowerCase();
        let score = 1.5;
        let ok = true;
        for (const w of words) {
          // "chat" or "ui/chat" names this folder itself, not just a file somewhere under it
          if (base === w || hay.endsWith('/' + w)) score -= 4;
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

/** Where the copies of picked folders are kept, in the project. */
export const COPIES = '.moga/code';
const isCopy = (at: string) => at.startsWith(COPIES + '/');

/** Writes the project's codebases, in moga.json and in the open project. */
function save(p: Project, all: Codebase[]) {
  const f = path.join(p.dir, 'moga.json');
  const { codebases: _, ...cfg } = JSON.parse(fs.readFileSync(f, 'utf8'));
  writeFileAtomic(f, JSON.stringify(all.length ? { ...cfg, codebases: all } : cfg, null, 2) + '\n');
  p.config.codebases = all.length ? all : undefined;
}
const saved = (p: Project): Codebase[] => JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8')).codebases ?? [];

/** What link_codebase takes: a folder where it is, or its source files sent whole (from a browser). */
export type CodebaseLink = { path?: string; name?: string; files?: { path: string; data: string }[] };

export async function linkCodebase(p: Project, i: CodebaseLink): Promise<CodebaseSummary> {
  if ((i.path === undefined) === (i.files === undefined)) throw new Error("link_codebase takes a folder's path, or its files");
  return i.files ? copyCodebase(p, i.files, i.name) : linkFolder(p, i.path!, i.name);
}

function linkFolder(p: Project, at: string, called?: string): Promise<CodebaseSummary> {
  if (!path.isAbsolute(at)) throw new Error('link a codebase by its absolute path');
  const dir = path.resolve(at);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`"${at}" is not a folder`);
  const all = saved(p);
  const same = all.find((c) => path.resolve(p.dir, c.path) === dir);
  if (same) return summarize({ ...same, path: dir });
  const taken = all.map((c) => c.name);
  const name = called ?? nameFor(dir, taken);
  checkCodebaseName(name);
  if (taken.includes(name)) throw new Error(`a codebase is called "${name}" already: pick another name`);
  const cb: Codebase = { name, path: dir };
  save(p, [...all, cb]);
  return summarize(cb);
}

/** The copy a picked folder was brought in as before: one of its name that shares at least half its files. A browser says
 * only a folder's name, and two products may both be called web. */
function copiedBefore(p: Project, all: Codebase[], picked: string, files: { path: string }[]): Codebase | undefined {
  const stem = nameFor(picked, []);
  const now = new Set(files.map((f) => f.path));
  return all.find((c) => {
    if (!isCopy(c.path) || !(c.name === stem || (c.name.startsWith(stem + '-') && /^\d+$/.test(c.name.slice(stem.length + 1))))) return false;
    const was = sourceFilesNow(path.resolve(p.dir, c.path));
    return was.filter((f) => now.has(f.path)).length * 2 >= was.length;
  });
}

/** The source files of a picked folder, copied into the project's own .moga/code. The same folder picked again takes the
 * place of the copy before it: the new one is whole on disk before moga.json names it. */
function copyCodebase(p: Project, files: { path: string; data: string }[], picked = 'code'): Promise<CodebaseSummary> {
  const all = saved(p);
  const before = copiedBefore(p, all, picked, files);
  const name =
    before?.name ??
    nameFor(
      picked,
      all.map((c) => c.name),
    );
  if (files.length > MAX_FILES) throw new Error(`the folder holds more than ${MAX_FILES} source files: pick the folder of the app itself`);
  const bytes = files.map((f) => {
    const parts = f.path.split('/');
    if (f.path.includes('\\') || parts.some((s) => !s || s === '..' || hiddenName(s)) || !sourcePath(f.path))
      throw new Error(`${f.path} is not a source file inside its folder`);
    const data = Buffer.from(f.data, 'base64');
    if (data.length > COPY_FILE_MAX) throw new Error(`${f.path} is larger than ${COPY_FILE_MAX >> 20} MB: it is not source`);
    return data;
  });
  if (bytes.reduce((n, b) => n + b.length, 0) > COPY_MAX)
    throw new Error(`the folder holds more than ${COPY_MAX >> 20} MB of source: pick the folder of the app itself`);
  const at = `${COPIES}/${crypto.randomUUID().slice(0, 8)}/${name}`;
  const dir = path.join(p.dir, ...at.split('/'));
  try {
    files.forEach((f, k) => {
      const out = path.join(dir, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, bytes[k]!);
    });
    const cb: Codebase = { name, path: at };
    save(p, before ? all.map((c) => (c === before ? cb : c)) : [...all, cb]);
  } catch (e) {
    removeCopy(p, at);
    throw e;
  }
  if (before) removeCopy(p, before.path);
  return summarize({ name, path: dir });
}

/** Stops using a codebase. A folder linked where it is stays as it is; a copy made of a picked folder goes. */
export function unlinkCodebase(p: Project, name: string) {
  const all = saved(p);
  const gone = all.find((c) => c.name === name);
  if (!gone) throw new Error(`no codebase "${name}" (list_codebases)`);
  save(
    p,
    all.filter((c) => c !== gone),
  );
  removeCopy(p, gone.path);
}

/** Takes away a copy this module made: the folder of its own that holds it, never anything else moga.json may name. */
function removeCopy(p: Project, at: string) {
  const id = /^\.moga\/code\/([0-9a-f]{8})\/[A-Za-z0-9_-]+$/.exec(at)?.[1];
  if (id) fs.rmSync(path.join(p.dir, ...COPIES.split('/'), id), { recursive: true, force: true });
}
