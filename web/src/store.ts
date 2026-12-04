// The project in the tab (DP9). The operations read and write files synchronously (node:fs, fs.ts), so the project
// lives in memory while the tab is open and is mirrored to the origin private file system (OPFS), where it survives a
// reload and where the service worker (sw.ts) serves media/ to the stage. First visit: the sample project is copied in.
import { Buffer } from 'buffer';
import fs, { touched, vol } from './node/fs.ts';
import { REPO } from '../../ops/project.ts';
import { language } from './words.ts';
import { addPrebuilt } from '../../ops/components.ts';

/** What the tab keeps: the project and the MOGA home (MOGA_HOME: projects, provider settings, the library index). */
export const ROOT = '/moga';
export const PROJECT = `${ROOT}/project`;
export const HOME = `${ROOT}/home`;
const OPFS_DIR = 'moga';

// What the operations read from the MOGA repo: the M3 Expressive and video tokens, the style packages,
// the agent's skills, put where ops/project.ts looks for them (REPO, from the module's own URL).
const repoText = import.meta.glob(['../../tokens/**/*.json', '../../styles/**/*', '../../skills/**/*.md'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

// The sample project: the one on the onboarding tour when it is in the repo, else the Tobs teaser. It comes in two
// languages: examples/sample for a Studio shown in Chinese, examples/sample-en for any other. Its text is loaded only
// when a first visit copies it in, so the page does not carry both copies. Its components come with their sources and
// with their builds (virtual:moga-prebuilt, made by web/vite.config.ts), since the tab cannot bundle.
const sampleText = import.meta.glob(
  [
    '../../examples/sample/**/*.{json,md,yaml}',
    '../../examples/sample-en/**/*.{json,md,yaml}',
    '../../examples/tobs/**/*.{json,md}',
    '../../examples/{sample,sample-en,tobs}/components/**/*.{ts,tsx,js,jsx}',
    '!**/golden/**',
    '!**/out/**',
  ],
  { query: '?raw', import: 'default' },
) as Record<string, () => Promise<string>>;
const sampleMedia = import.meta.glob(['../../examples/sample/media/**/*', '../../examples/sample-en/media/**/*', '../../examples/tobs/media/**/*'], {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const has = (name: string) => Object.keys(sampleText).some((k) => k.includes(`/examples/${name}/`));
/** The sample a first visit copies in: the one in the language Studio shows (zh and zh-Hant read the Chinese one). */
export function sampleFor(lang: string): string {
  if (!has('sample')) return 'tobs';
  return lang.startsWith('zh') || !has('sample-en') ? 'sample' : 'sample-en';
}
async function opfs(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR, { create: true });
}
async function dirFor(root: FileSystemDirectoryHandle, rel: string, create: boolean) {
  let d = root;
  const parts = rel.split('/');
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create });
  return { dir: d, name: parts.at(-1)! };
}
// How this browser writes to OPFS. createWritable where it exists (Chromium, Firefox, Safari 26+); Safari before 26
// (iOS 18 and earlier) has getFileHandle but no createWritable, so the write goes to a worker with a sync access handle
// (opfs-writer.ts). If neither works the project stays in memory for this visit: the tab still starts.
const canCreateWritable = typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype;
let writer: Worker | null = null;
let writerBroken = false;
let nextWrite = 0;
const pendingWrites = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
function opfsWriter(): Worker {
  if (writer) return writer;
  const w = new Worker(new URL('./opfs-writer.ts', import.meta.url), {
    type: 'module',
  });
  w.onmessage = (e: MessageEvent<import('./opfs-writer.ts').WriteReply>) => {
    const p = pendingWrites.get(e.data.id);
    pendingWrites.delete(e.data.id);
    if (e.data.error) p?.reject(new Error(e.data.error));
    else p?.resolve();
  };
  w.onerror = (e) => {
    for (const p of pendingWrites.values()) p.reject(new Error(e.message || 'OPFS writer failed'));
    pendingWrites.clear();
  };
  return (writer = w);
}
function writeInWorker(path: string, data: Uint8Array): Promise<void> {
  const id = ++nextWrite;
  return new Promise((resolve, reject) => {
    pendingWrites.set(id, { resolve, reject });
    opfsWriter().postMessage({ id, path, data });
  });
}
async function writeOpfs(root: FileSystemDirectoryHandle, rel: string, data: Uint8Array) {
  if (canCreateWritable) {
    const { dir, name } = await dirFor(root, rel, true);
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(data as unknown as ArrayBuffer);
    await w.close();
    return;
  }
  if (writerBroken) return;
  try {
    await writeInWorker(`${OPFS_DIR}/${rel}`, data);
  } catch (err) {
    writerBroken = true;
    console.warn('[moga] this browser cannot write to OPFS; the project is kept in memory for this visit', err);
  }
}
async function removeOpfs(root: FileSystemDirectoryHandle, rel: string) {
  try {
    const { dir, name } = await dirFor(root, rel, false);
    await dir.removeEntry(name, { recursive: true });
  } catch {}
}
async function* walk(d: FileSystemDirectoryHandle, prefix = ''): AsyncGenerator<[string, File]> {
  for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (h.kind === 'directory') yield* walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
    else yield [`${prefix}${name}`, await (h as FileSystemFileHandle).getFile()];
  }
}

function put(abs: string, data: string | Uint8Array) {
  fs.mkdirSync(abs.slice(0, abs.lastIndexOf('/')) || '/', { recursive: true });
  fs.writeFileSync(abs, typeof data === 'string' ? data : Buffer.from(data));
}

/** Loads the repo files and the project into memory: from OPFS when this browser has one, else the sample. */
export async function boot(): Promise<{ fresh: boolean }> {
  // a chunk of its own (about 200 KB, cached with the page's other hashed files)
  addPrebuilt((await import('virtual:moga-prebuilt')).default);
  for (const [k, text] of Object.entries(repoText)) put(`${REPO.replace(/\/$/, '')}/${k.replace(/^(\.\.\/)+/, '')}`, text);
  const root = await opfs();
  let any = false;
  for await (const [rel, file] of walk(root)) {
    if (rel.startsWith('project/')) any = true;
    put(`${ROOT}/${rel}`, new Uint8Array(await file.arrayBuffer()));
  }
  if (!any) await seed(root);
  touched.clear();
  return { fresh: !any };
}

async function seed(root: FileSystemDirectoryHandle) {
  const dir = `/examples/${sampleFor(language())}/`;
  const relOf = (k: string) => (k.includes(dir) ? k.slice(k.indexOf(dir) + dir.length) : null);
  for (const [k, load] of Object.entries(sampleText)) {
    const rel = relOf(k);
    if (rel) put(`${PROJECT}/${rel}`, await load());
  }
  for (const [k, url] of Object.entries(sampleMedia)) {
    const rel = relOf(k);
    if (!rel) continue;
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    put(`${PROJECT}/${rel}`, bytes);
  }
  // everything goes to OPFS before the stage asks the service worker for media
  for (const f of listFiles(PROJECT)) await writeOpfs(root, f.slice(ROOT.length + 1), fs.readFileSync(f) as Uint8Array);
}

function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return (fs.readdirSync(dir) as string[]).flatMap((n) => {
    const p = `${dir}/${n}`;
    return fs.statSync(p).isDirectory() ? listFiles(p) : [p];
  });
}

/** Mirrors what the last operations wrote or removed to OPFS. */
export async function flush(): Promise<void> {
  const paths = [...touched].filter((p) => p.startsWith(ROOT + '/'));
  touched.clear();
  if (!paths.length) return;
  const root = await opfs();
  for (const p of paths) {
    const rel = p.slice(ROOT.length + 1);
    if (!fs.existsSync(p)) await removeOpfs(root, rel);
    else if (fs.statSync(p).isDirectory()) for (const f of listFiles(p)) await writeOpfs(root, f.slice(ROOT.length + 1), fs.readFileSync(f) as Uint8Array);
    else await writeOpfs(root, rel, fs.readFileSync(p) as Uint8Array);
  }
}

/** Starts over from the sample project. */
export async function reset(): Promise<void> {
  const top = await navigator.storage.getDirectory();
  await top.removeEntry(OPFS_DIR, { recursive: true }).catch(() => {});
  vol.reset();
}

/** Adds a file the person dropped in (or one read from a repository) to media/. */
export async function addMedia(name: string, bytes: Uint8Array): Promise<string> {
  const safe = name.replace(/[^\w.-]+/g, '-');
  put(`${PROJECT}/media/${safe}`, bytes);
  await flush();
  return `media/${safe}`;
}

export const readProjectFile = (rel: string) => fs.readFileSync(`${PROJECT}/${rel}`) as Uint8Array;
