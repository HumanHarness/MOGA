// Projects (FR1): the projects a person works on, so several can be open at once, each in its own window. The list is
// kept in the MOGA home (MOGA_HOME, default ~/.moga): projects.json { projects: [{ id, dir, name, openedAt }] }.
// A project stays where it is on disk; the list only remembers it. Its id is fixed by its folder, so links to it hold.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ProjectEntry = { id: string; dir: string; name: string; openedAt: string; missing?: boolean };

export const home = () => process.env.MOGA_HOME || path.join(os.homedir(), '.moga');
const file = () => path.join(home(), 'projects.json');
export const idOf = (dir: string) => 'p' + crypto.createHash('sha1').update(path.resolve(dir)).digest('hex').slice(0, 10);

function load(): ProjectEntry[] {
  return fs.existsSync(file()) ? (JSON.parse(fs.readFileSync(file(), 'utf8')).projects as ProjectEntry[]) : [];
}
function save(all: ProjectEntry[]) {
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ projects: all.map(({ missing: _m, ...e }) => e) }, null, 2) + '\n');
}
const nameIn = (dir: string) => {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).name as string) || path.basename(dir);
  } catch {
    return path.basename(dir);
  }
};

/** Every project, the one opened last first; a project whose folder is gone is listed as missing. */
export function listProjects(): ProjectEntry[] {
  return load()
    .map((e) => (fs.existsSync(path.join(e.dir, 'moga.json')) ? { ...e, name: nameIn(e.dir) } : { ...e, missing: true }))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

/** Remembers a project folder (one with moga.json) and marks it opened now. */
export function openProject(dir: string): ProjectEntry {
  const d = path.resolve(dir);
  if (!fs.existsSync(path.join(d, 'moga.json'))) throw new Error(`no moga.json in ${d}: not a MOGA project (new_project makes one)`);
  const entry = { id: idOf(d), dir: d, name: nameIn(d), openedAt: new Date().toISOString() };
  save([entry, ...load().filter((e) => e.id !== entry.id)]);
  return entry;
}

/** Makes an empty project: in `dir`, or a folder named after it under the MOGA home's projects/. */
export function newProject(name: string, dir?: string): ProjectEntry {
  const d = path.resolve(dir ?? path.join(home(), 'projects', name.replace(/[\\/:*?"<>|]/g, '-')));
  if (fs.existsSync(path.join(d, 'moga.json'))) throw new Error(`${d} is a project already (open_project opens it)`);
  for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(d, sub), { recursive: true });
  fs.writeFileSync(path.join(d, 'moga.json'), JSON.stringify({ name }, null, 2) + '\n');
  return openProject(d);
}

/** The project with this id, from the list. */
export function projectById(id: string): ProjectEntry {
  const e = listProjects().find((x) => x.id === id);
  if (!e) throw new Error(`project ${id} not found (list_projects)`);
  if (e.missing) throw new Error(`project "${e.name}" is gone from ${e.dir}`);
  return e;
}

/** Forgets a project; its folder stays. */
export function forgetProject(id: string) {
  save(load().filter((e) => e.id !== id));
}
