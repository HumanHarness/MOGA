// Projects (FR1): the projects a person works on, so several can be open at once, each in its own window. The list is
// kept in the MOGA home (MOGA_HOME, default ~/.moga): projects.json { projects: [{ id, dir, name, openedAt }] }.
// A project stays where it is on disk; the list only remembers it. Its id is fixed by its folder, so links to it hold.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { home } from './home.ts';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { COPIES } from './codebases.ts';
import { forgetMemos } from './memo.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { downloadRefused, type ShareView } from './project.ts';

import type { CoverChoice, ProjectEntry } from '../core/project-info.ts';
import { FORMAT } from '../core/format-version.ts';
export type { ProjectEntry } from '../core/project-info.ts';

export { home };
const file = () => path.join(home(), 'projects.json');
export const idOf = (dir: string) => 'p' + crypto.createHash('sha1').update(path.resolve(dir)).digest('hex').slice(0, 10);

function load(): ProjectEntry[] {
  return fs.existsSync(file()) ? (JSON.parse(fs.readFileSync(file(), 'utf8')).projects as ProjectEntry[]) : [];
}
function save(all: ProjectEntry[]) {
  fs.mkdirSync(home(), { recursive: true });
  const kept = all.map(({ missing: _m, from: _f, folder: _d, cover: _c, compositions: _n, ...e }) => e);
  writeFileAtomic(file(), JSON.stringify({ projects: kept }, null, 2) + '\n');
}
/** A project's name, and the project package it was opened from, as its moga.json says. */
const metaIn = (dir: string): { name: string; from?: ProjectEntry['from'] } => {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { name?: string; from?: { package?: string; version?: string } };
    return { name: c.name || path.basename(dir), ...(c.from?.package ? { from: { package: c.from.package, version: c.from.version ?? '' } } : {}) };
  } catch {
    return { name: path.basename(dir) };
  }
};

/** What a project's summary (info) says came from elsewhere: how many media files are still to come (later), the
 * project package it was opened from, and the public link it is a view of (view, cloud-share.ts shareOpen). */
export function cameFrom(dir: string, later: number): { later?: number; from?: ProjectEntry['from']; view?: ShareView } {
  const { from } = metaIn(dir);
  const view = viewIn(dir);
  return { ...(later ? { later } : {}), ...(from ? { from } : {}), ...(view ? { view } : {}) };
}

/** cameFrom, and what was set by hand: the cover (set_cover) and the about (project_settings), if they were. What info
 * tells of a project besides its work. */
export const cameFromAndSet = (dir: string, later: number, set: { cover?: CoverChoice; about?: string }) => ({
  ...cameFrom(dir, later),
  ...(set.cover ? { cover: set.cover } : {}),
  ...(set.about ? { about: set.about } : {}),
});

/** The public link a project is a view of, if it is one (cloud-share.ts shareOpen). */
export function viewIn(dir: string): ShareView | undefined {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { view?: ShareView }).view;
  } catch {
    return undefined;
  }
}

/** moga.json as a downloaded copy of a viewed link has it: one's own project now, saying where it came from, as a copy
 * into one's cloud says (cloud-share.ts copyShared). */
function ownCopyConfig(json: string): string {
  const c = JSON.parse(json) as { view?: ShareView; from?: unknown };
  if (!c.view) return json;
  const { view, ...rest } = c;
  const from = { hub: view.hub, share: view.token, project: view.project, title: view.name, copied: new Date().toISOString() };
  return JSON.stringify({ ...rest, from }, null, 2);
}

/** Throws when the project may not leave MOGA whole: a view of a public link whose owner did not allow downloads. */
export function checkDownload(dir: string): void {
  const refused = downloadRefused(viewIn(dir));
  if (refused) throw new Error(refused);
}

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
    if (fs.existsSync(path.join(d, 'moga.json'))) return void out.push({ id: idOf(d), dir: d, ...metaIn(d), openedAt: '', found: root });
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

/** The projects on their way to the Trash: nothing opens one again meanwhile. */
const leaving = new Set<string>();

/** Every project: the ones opened here, the one opened last first (a folder that is gone is listed as missing), then the
 * ones found in the indexed folders. */
export function listProjects(): ProjectEntry[] {
  const opened = load()
    .map((e) => (fs.existsSync(path.join(e.dir, 'moga.json')) ? { ...e, ...metaIn(e.dir) } : { ...e, missing: true }))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const folders = indexedFolders();
  return [...opened, ...foundProjects().filter((f) => !opened.some((o) => o.id === f.id))]
    .filter((e) => !leaving.has(e.id))
    .map((e) => (e.missing ? e : { ...e, ...placeOf(e.dir, folders) }));
}

/** Where the cover of a project is kept whole (project_cover makes it), relative to its folder: what its
 * cloud project takes. */
export const COVER_FILE = 'out/cover/cover.png';
/** How wide the picture a Home card shows is: a card's width at twice its pixels, with room to spare. */
export const COVER_CARD_WIDTH = 640;
/** The cover shrunk to a card (a WebP of about 20 KB): what the Home shows, so it never decodes the whole picture. */
export const COVER_CARD = 'out/cover/cover.webp';
/** What the Home shows of a project besides its name: the indexed folder it is in, its cover and how many compositions
 * it has. */
function placeOf(dir: string, folders: string[]): Pick<ProjectEntry, 'folder' | 'cover' | 'compositions'> {
  const folder = folders.filter((f) => dir.startsWith(f + path.sep)).sort((a, b) => b.length - a.length)[0];
  let compositions = 0;
  try {
    // a composition is compositions/<name>.json or <name>.tsx (one name counted once: a TSX file beside its JSON is the same)
    const names = fs
      .readdirSync(path.join(dir, 'compositions'))
      .filter((f) => (f.endsWith('.json') && !f.endsWith('.graph.json')) || f.endsWith('.tsx'))
      .map((f) => f.replace(/\.(json|tsx)$/, ''));
    compositions = new Set(names).size;
  } catch {
    /* none yet */
  }
  return { ...(folder ? { folder } : {}), ...(fs.existsSync(path.join(dir, COVER_CARD)) ? { cover: COVER_CARD } : {}), compositions };
}

/** Moves a project's folder into another folder (one of the indexed folders, or any folder), keeping its name there
 * (with -2, -3… if taken), and lists it at its new place, opened when it was. Its id follows its folder, so it changes:
 * the new entry says which it was (`was`). A project already in that folder stays where it is. */
export function moveProject(id: string, to: string): ProjectEntry & { was: string } {
  const e = projectById(id);
  const into = path.resolve(to);
  if (!fs.existsSync(into) || !fs.statSync(into).isDirectory()) throw new Error(`no folder at ${into}`);
  if (path.dirname(e.dir) === into) return { ...e, was: id };
  if (into === e.dir || into.startsWith(e.dir + path.sep)) throw new Error('a project cannot move into its own folder');
  const base = path.join(into, path.basename(e.dir));
  let dest = base;
  for (let n = 2; fs.existsSync(dest); n++) dest = `${base}-${n}`;
  for (const f of onClosed) f(id, e.dir);
  try {
    fs.renameSync(e.dir, dest);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    // another disk: copied whole, then the old folder goes
    fs.cpSync(e.dir, dest, { recursive: true });
    fs.rmSync(e.dir, { recursive: true, force: true });
  }
  const moved = { id: idOf(dest), dir: dest, name: e.name, openedAt: e.openedAt };
  // kept at its place in the list (or added, for one found in an indexed folder and never opened here)
  const all = load().filter((x) => x.id !== moved.id);
  const at = all.findIndex((x) => x.id === id);
  if (at >= 0) all[at] = moved;
  else all.push(moved);
  save(all);
  for (const f of onMoved) f(e.dir, dest);
  return { ...moved, ...metaIn(dest), ...placeOf(dest, indexedFolders()), was: id };
}

/** What a copy for somewhere else leaves out: out/, which is made again, and the product's source copied out of a folder
 * picked in a browser, which is no more part of the project than a folder linked where it is (ops/codebases.ts). */
const staysHere = (rel: string) => rel === 'out' || rel === COPIES;

/** Copies a project's folder (all but out/, which is made again) to <to>/<its name>, where another computer finds it. */
export function exportProject(dir: string, to?: string): ProjectEntry {
  checkDownload(dir);
  const into = to ?? indexedFolders()[0];
  if (!into) throw new Error('say where to (to), or add a folder to index in Settings first');
  const name = metaIn(dir).name.replace(/[\\/:*?"<>|]/g, '-');
  const dest = path.join(path.resolve(into), name);
  if (path.resolve(dest) === path.resolve(dir)) throw new Error(`the project is in ${into} already`);
  if (fs.existsSync(dest)) throw new Error(`${dest} exists already`);
  fs.cpSync(dir, dest, { recursive: true, filter: (s) => !staysHere(path.relative(dir, s).split(path.sep).join('/')) });
  if (viewIn(dest)) fs.writeFileSync(path.join(dest, 'moga.json'), ownCopyConfig(fs.readFileSync(path.join(dest, 'moga.json'), 'utf8')));
  return { id: idOf(dest), dir: dest, name: metaIn(dest).name, openedAt: '', found: path.resolve(into) };
}

/** Remembers a project folder (one with moga.json) and marks it opened now. */
export function openProject(dir: string): ProjectEntry {
  const d = path.resolve(dir);
  if (!fs.existsSync(path.join(d, 'moga.json'))) throw new Error(`no moga.json in ${d}: not a MOGA project (new_project makes one)`);
  const entry = { id: idOf(d), dir: d, name: metaIn(d).name, openedAt: new Date().toISOString() };
  save([entry, ...load().filter((e) => e.id !== entry.id)]);
  return entry;
}

/** The composition a new project starts with (new_project makes it with new_composition), so it opens on something to
 * work in: its main composition, titled in the person's language. */
export const MAIN_COMPOSITION = { name: 'main', title: { zh: '主合成', en: 'Main' }, format: '1080p', fps: 30, duration: 10 } as const;

/** The sample project's name in each language (the Studio shows the same: guide.sample_name). MOGA does not ship it:
 * it is the official project package @moga/sample (Chinese, from examples/sample) or @moga/sample-en (any other), opened
 * from the Marketplace as a copy of one's own. */
export const samplePackage = (lang = 'en') => (lang.startsWith('zh') ? '@moga/sample' : '@moga/sample-en');
export const sampleName = (lang = 'en') => (lang.startsWith('zh') ? 'MOGA 样例工程' : 'MOGA sample project');

/** Makes an empty project. */
export function newProject(name: string, dir?: string): ProjectEntry {
  const d = path.resolve(dir ?? path.join(home(), 'projects', name.replace(/[\\/:*?"<>|]/g, '-')));
  initProject(name, d);
  return openProject(d);
}

/** A package is registered only after its compositions have compiled. */
export function initProject(name: string, d: string) {
  if (fs.existsSync(path.join(d, 'moga.json'))) throw new Error(`${d} is a project already (open_project opens it)`);
  for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(d, sub), { recursive: true });
  fs.writeFileSync(path.join(d, 'moga.json'), JSON.stringify({ name, compositionFiles: true, format: FORMAT }, null, 2) + '\n');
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

/** Renames a project: the name in its moga.json. Its folder stays where it is, so its id and every link to it hold. */
export function renameProject(id: string, name: string): ProjectEntry {
  const e = projectById(id);
  const f = path.join(e.dir, 'moga.json');
  writeFileAtomic(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), name }, null, 2) + '\n');
  return { ...e, name };
}

/** Copies a project (its folder, all but out/) beside it as a project of its own named `name`, and opens it. */
export function duplicateProject(id: string, name: string): ProjectEntry {
  const e = projectById(id);
  const base = path.join(path.dirname(e.dir), name.replace(/[\\/:*?"<>|]/g, '-'));
  let dest = base;
  for (let n = 2; fs.existsSync(dest); n++) dest = `${base}-${n}`;
  fs.cpSync(e.dir, dest, { recursive: true, filter: (s) => path.relative(e.dir, s).split(path.sep)[0] !== 'out' });
  const f = path.join(dest, 'moga.json');
  writeFileAtomic(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), name }, null, 2) + '\n');
  return openProject(dest);
}

/** Heard when a project is closed, before it is deleted or taken off the list with close, with its id and folder:
 * `moga serve` and the web version drop the handler they keep for it, which ends its live updates (their folder
 * watches) and closes its renderer. */
export const onClosed = new Set<(id: string, dir: string) => void>();
// what this process read from its files and kept (ops/memo.ts) is let go with it
onClosed.add((_, dir) => forgetMemos(dir));
/** Heard after a project's folder moved (moveProject), with its old and new folder: what MOGA keeps for it by its id in
 * the MOGA home (its cloud project, its live-sync room) follows it to its new id. */
export const onMoved = new Set<(from: string, to: string) => void>();

/** Closes a project in this process: whatever serves it lets it go (onClosed). */
export function closeProject(id: string, dir: string) {
  for (const f of onClosed) f(id, dir);
}

/** Deletes a project: its whole folder (compositions, media, history, conversations, renders) goes to the system's Trash,
 * or for good with trash false, and it leaves the list. What serves it lets it go first, so no watch holds the folder.
 * A project whose folder is gone already only leaves the list. */
export async function deleteProject(id: string, trash: boolean, toTrash: (dir: string) => Promise<void>): Promise<ProjectEntry & { trashed: boolean }> {
  const e = listProjects().find((x) => x.id === id);
  if (!e) throw new Error(`no project with id "${id}" (list_projects lists them)`);
  const gone = !fs.existsSync(path.join(e.dir, 'moga.json'));
  leaving.add(id);
  try {
    closeProject(id, e.dir);
    if (!gone) {
      if (trash) await toTrash(e.dir);
      else fs.rmSync(e.dir, { recursive: true, force: true });
    }
    forgetProject(id);
  } finally {
    leaving.delete(id);
  }
  return { ...e, trashed: trash && !gone };
}

/** A project as one file: its folder zipped, all but out/ (renders and caches are made again where it is opened). The
 * same file opens on the desktop and on trymoga.app (openPack), so a project moves between them either way. */
export function packProject(dir: string, destination?: string): Uint8Array {
  checkDownload(dir);
  const files: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      const rel = path.relative(dir, f).split(path.sep).join('/');
      if (staysHere(rel) || (destination && !path.relative(destination, f))) continue;
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) files[rel] = new Uint8Array(fs.readFileSync(f));
    }
  };
  walk(dir);
  if (files['moga.json']) files['moga.json'] = new TextEncoder().encode(ownCopyConfig(new TextDecoder().decode(files['moga.json'])));
  // pictures, video and sound are compressed already
  return zipSync(files, { level: 6, mtime: new Date(1980, 0, 2) });
}

/** Opens a packed project (packProject) as a new project under the MOGA home's projects/, named as it was (or
 * <name>-2 where that name is taken). */
export function openPack(bytes: Uint8Array, name?: string): ProjectEntry {
  return openFiles(unzipSync(bytes), name);
}

/** Opens a project from its files by path (a packed project's, or the part of one read from the web), as openPack;
 * once its files are written, `before` hears the folder (open-link.ts notes there what comes later). `dir`: the folder it
 * goes in, which must not hold anything yet. */
export function openFiles(files: Record<string, Uint8Array>, name?: string, before?: (dir: string) => void, dir?: string): ProjectEntry {
  if (!files['moga.json']) throw new Error('not a MOGA project file: it has no moga.json');
  for (const rel of Object.keys(files))
    if (rel.startsWith('/') || rel.split('/').includes('..')) throw new Error(`not a MOGA project file: it writes outside its folder (${rel})`);
  const base = (name || JSON.parse(new TextDecoder().decode(files['moga.json'])).name || 'project').replace(/[\\/:*?"<>|]/g, '-');
  const root = path.join(home(), 'projects');
  let d = dir ? path.resolve(dir) : path.join(root, base);
  if (dir && fs.existsSync(d) && fs.readdirSync(d).length) throw new Error(`${d} is not empty: give a folder that is not there yet`);
  for (let n = 2; !dir && fs.existsSync(d); n++) d = path.join(root, `${base}-${n}`);
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const f = path.join(d, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
  }
  before?.(d);
  return openProject(d);
}
