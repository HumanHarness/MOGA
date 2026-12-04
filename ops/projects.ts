// Projects (FR1): the projects a person works on, so several can be open at once, each in its own window. The list is
// kept in the MOGA home (MOGA_HOME, default ~/.moga): projects.json { projects: [{ id, dir, name, openedAt }] }.
// A project stays where it is on disk; the list only remembers it. Its id is fixed by its folder, so links to it hold.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { writeFileAtomic } from './write-atomic.ts';

export type ProjectEntry = {
  id: string;
  dir: string;
  name: string;
  openedAt: string;
  missing?: boolean;
  /** Found in this indexed folder, not opened here yet. */ found?: string;
};

export const home = () => process.env.MOGA_HOME || path.join(os.homedir(), '.moga');
const file = () => path.join(home(), 'projects.json');
export const idOf = (dir: string) => 'p' + crypto.createHash('sha1').update(path.resolve(dir)).digest('hex').slice(0, 10);

function load(): ProjectEntry[] {
  return fs.existsSync(file()) ? (JSON.parse(fs.readFileSync(file(), 'utf8')).projects as ProjectEntry[]) : [];
}
function save(all: ProjectEntry[]) {
  fs.mkdirSync(home(), { recursive: true });
  writeFileAtomic(file(), JSON.stringify({ projects: all.map(({ missing: _m, ...e }) => e) }, null, 2) + '\n');
}
const nameIn = (dir: string) => {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).name as string) || path.basename(dir);
  } catch {
    return path.basename(dir);
  }
};

// Indexed folders: folders a person keeps projects in (a synced drive, a shared disk). Every project found in one is
// listed without opening it first, so work continues on another computer from the files alone. Kept in the MOGA home:
// settings.json { folders: string[] }.
const settingsFile = () => path.join(home(), 'settings.json');
const settings = (): { folders?: string[] } => (fs.existsSync(settingsFile()) ? JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) : {});
export const indexedFolders = (): string[] => settings().folders ?? [];
export function indexFolder(dir: string, remove = false): string[] {
  const d = path.resolve(dir);
  if (!remove && !fs.existsSync(d)) throw new Error(`no folder at ${d}`);
  const folders = remove ? indexedFolders().filter((f) => f !== d) : [...new Set([...indexedFolders(), d])];
  fs.mkdirSync(home(), { recursive: true });
  writeFileAtomic(settingsFile(), JSON.stringify({ ...settings(), folders }, null, 2) + '\n');
  return folders;
}
/** The projects in the indexed folders: any folder with a moga.json, up to three levels down. */
export function foundProjects(): ProjectEntry[] {
  const out: ProjectEntry[] = [];
  const walk = (d: string, root: string, depth: number) => {
    if (fs.existsSync(path.join(d, 'moga.json'))) return void out.push({ id: idOf(d), dir: d, name: nameIn(d), openedAt: '', found: root });
    if (depth >= 3) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') walk(path.join(d, e.name), root, depth + 1);
  };
  for (const f of indexedFolders()) if (fs.existsSync(f)) walk(f, f, 0);
  return out;
}

/** Every project: the ones opened here, the one opened last first (a folder that is gone is listed as missing), then the
 * ones found in the indexed folders. */
export function listProjects(): ProjectEntry[] {
  const opened = load()
    .map((e) => (fs.existsSync(path.join(e.dir, 'moga.json')) ? { ...e, name: nameIn(e.dir) } : { ...e, missing: true }))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  return [...opened, ...foundProjects().filter((f) => !opened.some((o) => o.id === f.id))];
}

/** Copies a project's folder (all but out/, which is made again) to <to>/<its name>, where another computer finds it. */
export function exportProject(dir: string, to?: string): ProjectEntry {
  const into = to ?? indexedFolders()[0];
  if (!into) throw new Error('say where to (to), or add a folder to index in Settings first');
  const name = nameIn(dir).replace(/[\\/:*?"<>|]/g, '-');
  const dest = path.join(path.resolve(into), name);
  if (path.resolve(dest) === path.resolve(dir)) throw new Error(`the project is in ${into} already`);
  if (fs.existsSync(dest)) throw new Error(`${dest} exists already`);
  fs.cpSync(dir, dest, { recursive: true, filter: (s) => path.relative(dir, s).split(path.sep)[0] !== 'out' });
  return { id: idOf(dest), dir: dest, name: nameIn(dest), openedAt: '', found: path.resolve(into) };
}

/** Remembers a project folder (one with moga.json) and marks it opened now. */
export function openProject(dir: string): ProjectEntry {
  const d = path.resolve(dir);
  if (!fs.existsSync(path.join(d, 'moga.json'))) throw new Error(`no moga.json in ${d}: not a MOGA project (new_project makes one)`);
  const entry = { id: idOf(d), dir: d, name: nameIn(d), openedAt: new Date().toISOString() };
  save([entry, ...load().filter((e) => e.id !== entry.id)]);
  return entry;
}

/** The composition a new project starts with (new_project makes it with new_composition), so it opens on something to
 * work in: its main composition, titled in the person's language. */
export const MAIN_COMPOSITION = { name: 'main', title: { zh: '主合成', en: 'Main' }, format: '1080p', fps: 30, duration: 10 } as const;

/** The sample project MOGA ships: a short film with its footage, pictures and music, to try things on. It comes in two
 * languages, examples/sample (Chinese) and examples/sample-en (any other); a checkout without the English one copies
 * the Chinese one. */
export const SAMPLE = path.resolve(import.meta.dirname, '..', 'examples', 'sample');
export function sampleDir(lang = 'en'): string {
  const en = `${SAMPLE}-en`;
  return lang.startsWith('zh') || !fs.existsSync(en) ? SAMPLE : en;
}
/** The sample's name in each language; the Studio shows the same two (guide.sample_name). */
export const sampleName = (lang = 'en') => (lang.startsWith('zh') ? 'MOGA 样例工程' : 'MOGA sample project');

/** Makes a project: empty, or (sample) a copy of the sample project in `lang` that is the person's own to change. A
 * sample already copied under that name is opened again rather than copied twice, so the person's changes stay. */
export function newProject(name: string, dir?: string, sample = false, lang?: string): ProjectEntry {
  const d = path.resolve(dir ?? path.join(home(), 'projects', name.replace(/[\\/:*?"<>|]/g, '-')));
  if (fs.existsSync(path.join(d, 'moga.json'))) {
    if (sample) return openProject(d);
    throw new Error(`${d} is a project already (open_project opens it)`);
  }
  if (sample) {
    // a caller that names no language (the 0.1.0 app) gets the one its sample's name is in
    const from = sampleDir(lang ?? (name === sampleName('zh') ? 'zh' : 'en'));
    // renders and golden frames are made again where they are needed
    fs.cpSync(from, d, {
      recursive: true,
      filter: (f) =>
        !path
          .relative(from, f)
          .split(path.sep)
          .some((p) => p === 'out' || p === 'golden'),
    });
    const m = JSON.parse(fs.readFileSync(path.join(d, 'moga.json'), 'utf8'));
    fs.writeFileSync(path.join(d, 'moga.json'), JSON.stringify({ ...m, name }, null, 2) + '\n');
    return openProject(d);
  }
  for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(d, sub), { recursive: true });
  fs.writeFileSync(path.join(d, 'moga.json'), JSON.stringify({ name }, null, 2) + '\n');
  return openProject(d);
}

/** The project with this id, from the list. */
export function projectById(id: string): ProjectEntry {
  const e = listProjects().find((x) => x.id === id);
  if (!e)
    throw new Error(
      `no project with id "${id}": projects are opened by their id (list_projects lists them${
        listProjects().length
          ? `: ${listProjects()
              .slice(0, 8)
              .map((x) => `${x.id} ${x.name}`)
              .join(', ')}`
          : ''
      }); an agent in a conversation is already in its project`,
    );
  if (e.missing) throw new Error(`project "${e.name}" is gone from ${e.dir}`);
  return e;
}

/** Forgets a project; its folder stays. */
export function forgetProject(id: string) {
  save(load().filter((e) => e.id !== id));
}

/** A project as one file: its folder zipped, all but out/ (renders and caches are made again where it is opened). The
 * same file opens on the desktop and on trymoga.app (openPack), so a project moves between them either way. */
export function packProject(dir: string): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      const rel = path.relative(dir, f).split(path.sep).join('/');
      if (rel === 'out') continue;
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) files[rel] = new Uint8Array(fs.readFileSync(f));
    }
  };
  walk(dir);
  // pictures, video and sound are compressed already
  return zipSync(files, { level: 6, mtime: new Date(1980, 0, 2) });
}

/** Opens a packed project (packProject) as a new project under the MOGA home's projects/, named as it was (or
 * <name>-2 where that name is taken). */
export function openPack(bytes: Uint8Array, name?: string): ProjectEntry {
  return openFiles(unzipSync(bytes), name);
}

/** Opens a project from its files by path (a packed project's, or the part of one read from the web), as openPack;
 * once its files are written, `before` hears the folder (open-link.ts notes there what comes later). */
export function openFiles(files: Record<string, Uint8Array>, name?: string, before?: (dir: string) => void): ProjectEntry {
  if (!files['moga.json']) throw new Error('not a MOGA project file: it has no moga.json');
  for (const rel of Object.keys(files))
    if (rel.startsWith('/') || rel.split('/').includes('..')) throw new Error(`not a MOGA project file: it writes outside its folder (${rel})`);
  const base = (name || JSON.parse(new TextDecoder().decode(files['moga.json'])).name || 'project').replace(/[\\/:*?"<>|]/g, '-');
  const root = path.join(home(), 'projects');
  let d = path.join(root, base);
  for (let n = 2; fs.existsSync(d); n++) d = path.join(root, `${base}-${n}`);
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const f = path.join(d, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
  }
  before?.(d);
  return openProject(d);
}
