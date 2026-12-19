// The extensions installed on this computer and what the person let each do (docs/decisions/tool-panels.md).
// Kept in the MOGA home, never in a project, so opening someone's project installs, enables and runs nothing.
//
//   extensions/files/<hash>/            a version's files, by their content
//   extensions/installed/<id>.json      where it came from and the versions kept, newest last
//   extensions/grants/<id>/all.json         what the person accepted, once for all projects
//   extensions/grants/<id>/<project>.json   whether it is off in that project
//   extensions/data/<id>/               what its views keep (NSH's Storage)
//   extensions/takes/<id>/<project>/        the last take written on each element, as it was recorded
//
// Every MOGA process reads these on each call an extension makes (ops/extension-access.ts), so a grant taken away in one
// is gone in all. A grant is only ever written by enabling and removed by disabling everywhere: an update works out from
// the versions kept which one a grant still covers, and never rewrites a grant another process may be taking away.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  incompatible,
  insidePath,
  MANIFEST_FILE,
  MOGA_VERSION,
  readManifest,
  sameGrants,
  type ExtensionManifest,
  type Grants,
} from '../core/extension-manifest.ts';
import type { ExtensionState } from '../core/extension-rpc.ts';
import { contentHash, sha } from './package-format.ts';
import { home, onClosed } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

const MAX_FILES = 200;
const MAX_BYTES = 5 << 20;

type Version = { hash: string; manifest: ExtensionManifest };
/** `key` is made anew each time the extension is installed from nothing, so no grant outlives an uninstall. */
type Installed = { format: 1; id: string; key: string; source: string; versions: Version[] };
type Grant = { format: 1; id: string; installed: string } & Grants;
/** An extension in one project: `id` is made anew each time it is turned on or off there, and as the project closes, so a
 * lease opened before counts no more. No file: on, as the grant says. */
type Here = { format: 1; id: string; off: boolean };

const root = () => path.join(home(), 'extensions');
const recordFile = (id: string) => path.join(root(), 'installed', sha(id) + '.json');
const filesDir = (hash: string) => path.join(root(), 'files', hash);
const grantsDir = (id: string) => path.join(root(), 'grants', sha(id));
/** The takes kept for mapping again (ops/panel/takes.ts). */
export const takesDir = (id: string) => path.join(root(), 'takes', sha(id));
/** What its views keep, gone as it is uninstalled. */
export const dataDir = (id: string) => path.join(root(), 'data', sha(id));
const grantFile = (id: string) => path.join(grantsDir(id), 'all.json');
const hereFile = (id: string, project: string) => path.join(grantsDir(id), project + '.json');

/** Heard after what an extension may do has changed, so the leases it ends in this process end at once
 * (ops/extension-access.ts). */
export const onAccessChanged = new Set<() => void>();
const changed = () => onAccessChanged.forEach((f) => f());

const followers = new Set<() => void>();
let watching: fs.FSWatcher | undefined;
/** Hears every change of what is installed and granted, whichever process made it (the CLI's beside an open Studio). A
 * lease it ended ends here too, before the extension's next call. Answers how to stop. */
export function followExtensions(hear: () => void): () => void {
  followers.add(hear);
  if (!watching) {
    for (const d of ['installed', 'grants']) fs.mkdirSync(path.join(root(), d), { recursive: true });
    let soon: NodeJS.Timeout | undefined;
    watching = fs.watch(root(), { recursive: true }, (_, f) => {
      if (!f || !/^(installed|grants)\b/.test(f)) return;
      clearTimeout(soon);
      soon = setTimeout(() => {
        changed();
        followers.forEach((h) => h());
      }, 60);
    });
    watching.on('error', () => {});
  }
  return () => {
    followers.delete(hear);
    if (followers.size) return;
    watching?.close();
    watching = undefined;
  };
}

/** A project as a lease names it: its folder, through any link to it. */
export function projectKey(dir: string): string {
  try {
    return sha(fs.realpathSync(dir));
  } catch {
    return sha(path.resolve(dir));
  }
}

/** A file that is missing, half written or not ours grants nothing. */
function read<T extends { format: 1; id: string }>(file: string, id?: string): T | null {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    return v?.format === 1 && (id === undefined || v.id === id) ? v : null;
  } catch {
    return null;
  }
}
/** One that cannot be read is off. */
const here = (id: string, project: string): Here | null =>
  fs.existsSync(hereFile(id, project)) ? (read<Here>(hereFile(id, project)) ?? { format: 1, id: '', off: true }) : null;
const turn = (id: string, project: string, off: boolean) => {
  fs.mkdirSync(grantsDir(id), { recursive: true });
  writeFileAtomic(hereFile(id, project), JSON.stringify({ format: 1, id: crypto.randomUUID(), off } satisfies Here));
};

/** How an extension stands in a project now. `grant` is what the person accepted, with none where it is off; its id changes
 * as it is turned off and on. `runs` is the version a grant covers: the newest one that asks for exactly that. */
export function standing(id: string, project: string): { installed: Installed; latest: Version; why: string | null; grant?: Grant; runs?: Version } | null {
  const installed = read<Installed>(recordFile(id), id);
  const latest = installed?.versions.at(-1);
  if (!installed || !latest) return null;
  const g = read<Grant>(grantFile(id));
  const at = here(id, project);
  const grant = g && g.installed === installed.key && !at?.off ? { ...g, id: `${g.id} ${at?.id ?? ''}` } : undefined;
  const runs = grant && installed.versions.findLast((v) => sameGrants(v.manifest.grants, grant));
  return { installed, latest, why: incompatible(latest.manifest, MOGA_VERSION), ...(grant && runs ? { grant, runs } : {}) };
}

function stateOf(id: string, project: string): ExtensionState {
  const s = standing(id, project);
  if (!s) throw new Error(`no extension "${id}" is installed`);
  const m = s.latest.manifest;
  return {
    id,
    title: m.title,
    version: m.version,
    source: s.installed.source,
    panels: m.contributes.panels.map((p) => ({ id: p.id, title: p.title })),
    views: m.contributes.views.map((p) => ({ id: p.id, title: p.title })),
    asks: m.grants.operations,
    hosts: m.grants.network,
    state: s.why ? 'incompatible' : !s.grant ? 'off' : s.runs === s.latest ? 'on' : 'waiting',
    ...(s.grant && s.runs ? { granted: { operations: s.grant.operations, hosts: s.grant.network, version: s.runs.manifest.version } } : {}),
    ...(s.why ? { why: s.why } : {}),
  };
}

export function listExtensions(dir: string): ExtensionState[] {
  const folder = path.join(root(), 'installed');
  if (!fs.existsSync(folder)) return [];
  const ids = fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => read<Installed>(path.join(folder, f))?.id ?? []);
  const project = projectKey(dir);
  return ids.sort().map((id) => stateOf(id, project));
}

/** The extension's files, read once: what is hashed is what is kept. Names starting with a dot and node_modules are left
 * out; a symbolic link anywhere else refuses the folder. */
export function readFolder(dir: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let bytes = 0;
  const walk = (rel: string) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (d.name.startsWith('.') || d.name === 'node_modules') continue;
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) {
        walk(r);
        continue;
      }
      if (!d.isFile()) throw new Error(`${r} is a link or not a plain file: an extension holds only its own files`);
      if (!insidePath(r)) throw new Error(`${r} is not a name an extension's file can have`);
      const size = fs.statSync(path.join(dir, r)).size;
      if (files.size >= MAX_FILES || bytes + size > MAX_BYTES) throw new Error(`an extension holds at most ${MAX_FILES} files and ${MAX_BYTES >> 20} MB`);
      const data = fs.readFileSync(path.join(dir, r));
      bytes += data.length;
      files.set(r, data);
    }
  };
  walk('');
  return files;
}

export const filesHash = (files: Map<string, Buffer>) => contentHash(Object.fromEntries([...files].map(([p, b]) => [p, sha(b)])));
/** The files of a version that is installed. */
export const installedFiles = (hash: string) => readFolder(filesDir(hash));

/** Keeps the files under their hash: written beside and renamed, so a folder there is always whole. */
function keep(files: Map<string, Buffer>): string {
  const hash = filesHash(files);
  const to = filesDir(hash);
  if (fs.existsSync(to)) return hash;
  const tmp = `${to}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    for (const [p, b] of files) {
      fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true });
      fs.writeFileSync(path.join(tmp, p), b);
    }
    try {
      fs.renameSync(tmp, to);
    } catch (e) {
      // another process kept the same files meanwhile
      if (!fs.existsSync(to)) throw e;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return hash;
}

/** Installs an extension from a folder, or updates it from the same folder. Runs none of its code and grants nothing. */
export function installExtension(from: string, dir: string): ExtensionState {
  const folder = path.resolve(from);
  if (!fs.existsSync(path.join(folder, MANIFEST_FILE))) throw new Error(`there is no ${MANIFEST_FILE} in ${folder}`);
  const source = fs.realpathSync(folder);
  const files = readFolder(source);
  const declared = files.get(MANIFEST_FILE);
  if (!declared) throw new Error(`${MANIFEST_FILE} is not a plain file`);
  const manifest = readManifest(declared.toString('utf8'));
  const { id } = manifest;
  const scope = id.split('/')[0];
  if (scope === '@moga') throw new Error(`"${id}" cannot be installed from a folder: @moga/ is kept for what MOGA publishes`);
  if (scope !== '@local') throw new Error(`"${id}" cannot be installed from a folder: name it @local/${id.split('/')[1]} until it is published`);
  for (const p of [...manifest.contributes.panels, ...manifest.contributes.views])
    if (!files.has(p.entry)) throw new Error(`${MANIFEST_FILE} names ${p.entry}, which is not in the folder`);

  const file = recordFile(id);
  const had = read<Installed>(file, id);
  if (had && had.source !== source) throw new Error(`"${id}" is installed from ${had.source}: uninstall it first, or give this one another id`);
  const version = { hash: keep(files), manifest };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (had) {
    // the newest version of each list it asked for is kept: the one a grant of that list runs
    const versions = [...had.versions.filter((v) => !sameGrants(v.manifest.grants, manifest.grants)), version];
    writeFileAtomic(file, JSON.stringify({ ...had, versions } satisfies Installed, null, 2));
    for (const v of had.versions) if (!versions.some((x) => x.hash === v.hash)) fs.rmSync(filesDir(v.hash), { recursive: true, force: true });
  } else {
    const record: Installed = { format: 1, id, key: crypto.randomUUID(), source, versions: [version] };
    // a record that cannot be read is replaced; one another folder made meanwhile is not
    if (fs.existsSync(file) && !read<Installed>(file)) fs.rmSync(file);
    fs.writeFileSync(file, JSON.stringify(record, null, 2), { flag: 'wx' });
  }
  changed();
  return stateOf(id, projectKey(dir));
}

/** Lets it do what it asks, in every project it was not turned off in, and turns it on in this one. */
export function enableExtension(id: string, operations: string[], hosts: string[], dir: string): ExtensionState {
  const project = projectKey(dir);
  const s = standing(id, project);
  if (!s) throw new Error(`no extension "${id}" is installed`);
  if (s.why) throw new Error(`${id} cannot run here. ${s.why}`);
  const asks = s.latest.manifest.grants;
  if (!sameGrants({ operations: [...operations].sort(), network: [...hosts].sort() } as Grants, asks))
    throw new Error(
      `${id} asks for ${asks.operations.join(', ') || 'no operations'}${asks.network.length ? ` and to reach ${asks.network.join(', ')}` : ''}: accept exactly those`,
    );
  // enabled already with the same list: what is open now goes on, here and in other projects
  const had = read<Grant>(grantFile(id));
  if (!had || had.installed !== s.installed.key || !sameGrants(had, asks)) {
    const grant: Grant = { format: 1, id: crypto.randomUUID(), installed: s.installed.key, ...asks };
    fs.mkdirSync(grantsDir(id), { recursive: true });
    writeFileAtomic(grantFile(id), JSON.stringify(grant, null, 2));
  }
  if (here(id, project)?.off) turn(id, project, false);
  // an older version that went on under what was accepted before gives way
  changed();
  return stateOf(id, project);
}

/** Turns it off in this project, or takes back what it may do in all of them. */
export function disableExtension(id: string, everywhere: boolean, dir: string): ExtensionState {
  const project = projectKey(dir);
  if (!standing(id, project)) throw new Error(`no extension "${id}" is installed`);
  if (everywhere) fs.rmSync(grantFile(id), { force: true });
  else turn(id, project, true);
  changed();
  return stateOf(id, project);
}

export function uninstallExtension(id: string): { id: string } {
  const installed = read<Installed>(recordFile(id), id);
  if (!installed) throw new Error(`no extension "${id}" is installed`);
  // the record first: without it no grant counts
  fs.rmSync(recordFile(id), { force: true });
  changed();
  for (const dir of [grantsDir(id), takesDir(id), dataDir(id)]) fs.rmSync(dir, { recursive: true, force: true });
  for (const v of installed.versions) fs.rmSync(filesDir(v.hash), { recursive: true, force: true });
  return { id };
}

// A project moved, deleted or taken off the list: what an extension has under way there ends. One turned off stays off.
onClosed.add((_, dir) => {
  const project = projectKey(dir);
  const folder = path.join(root(), 'installed');
  for (const f of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    const id = read<Installed>(path.join(folder, f))?.id;
    if (id && standing(id, project)?.grant) turn(id, project, false);
  }
  changed();
});
