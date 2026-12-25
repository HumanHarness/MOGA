// Folders of the person's computer as a browser gives them to a page: read whole from the one picked, or written into
// it. Nothing here asks the kernel or says anything to the person (folder.ts, projects.tsx).
import { unzipSync } from 'fflate';

/** A file of the folder picked: where it is in the folder (`/` between parts) and its bytes. */
type Entry = { rel: string; file: File };
type DirHandle = {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  getDirectoryHandle(name: string, o?: { create: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create: boolean }): Promise<FileHandle>;
  removeEntry(name: string, o?: { recursive: boolean }): Promise<void>;
};
type FileHandle = {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(b: Uint8Array): Promise<void>; close(): Promise<void> }>;
};
type InputEl = {
  type: string;
  multiple: boolean;
  webkitdirectory: boolean;
  style: { display: string };
  files: ArrayLike<File & { webkitRelativePath: string }> | null;
  addEventListener(e: string, f: () => void, o?: object): void;
  click(): void;
  remove(): void;
};
type PageWindow = {
  showDirectoryPicker?: (o?: object) => Promise<DirHandle>;
  document: { createElement(t: 'input'): InputEl; body: { appendChild(n: unknown): void } };
};

/** What a project folder holds that a copy leaves out: renders and caches (made again where it opens), and what tools
 * keep beside it. */
const SKIP = new Set(['out', '.git', 'node_modules', '.DS_Store', 'Thumbs.db']);
const kept = (name: string) => !SKIP.has(name);
/** Which folders and files of a picked folder, by name, are looked into and taken. */
type Keep = (name: string) => boolean;

/** NSH runs the Studio in a frame of the page: the page asks. */
const pageWindow = () => ((globalThis as { top?: PageWindow | null }).top ?? globalThis) as unknown as PageWindow;

/** Whether this browser lets a page write into a folder the person picks (Chrome and Edge do). */
export const writesFolders = () => !!pageWindow().showDirectoryPicker;
/** Asks for a folder to write into; null when the person cancelled. Asked first, on the press itself: a browser opens its
 * picker only then. */
export const pickToWrite = () => orCancelled(pageWindow().showDirectoryPicker!({ id: 'moga-copy', mode: 'readwrite' }));

/** A project packed as one file (pack_project), written out as a folder called `name` in the folder picked, as the
 * desktops' export_project leaves it. moga.json, which makes the folder a project, is written last; a copy that fails
 * part of the way is taken away again. False when the folder holds something of that name already, which is left alone. */
export async function writeProjectFolder(into: DirHandle, name: string, pack: Uint8Array): Promise<boolean> {
  const there = await into.getDirectoryHandle(name).catch((e: Error) => {
    // a file of that name (TypeMismatchError) is in the way too; anything else is why the folder cannot be read
    if (e.name === 'NotFoundError') return null;
    if (e.name === 'TypeMismatchError') return true;
    throw e;
  });
  if (there) return false;
  const files = Object.entries(unzipSync(pack)).sort(([a], [b]) => Number(a === 'moga.json') - Number(b === 'moga.json'));
  const root = await into.getDirectoryHandle(name, { create: true });
  try {
    for (const [rel, bytes] of files) {
      const parts = rel.split('/');
      let dir = root;
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const out = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await out.write(bytes);
      await out.close();
    }
  } catch (e) {
    await into.removeEntry(name, { recursive: true }).catch(() => {});
    throw e;
  }
  return true;
}

/** What a picker gives, or null when the person cancelled it. */
const orCancelled = <T>(picked: Promise<T>): Promise<T | null> =>
  picked.catch((e: Error) => {
    if (e.name === 'AbortError') return null;
    throw e;
  });

/** A folder picked in the browser, every file read: its name and its files. `id` lets the browser start where the
 * same kind of pick last ended. */
export function pickInPage(id: string, keep: Keep = kept): Promise<{ name: string; files: Entry[] } | null> {
  const page = pageWindow();
  return page.showDirectoryPicker ? viaHandle(page.showDirectoryPicker, id, keep) : viaInput(page, keep);
}

async function viaHandle(pick: NonNullable<PageWindow['showDirectoryPicker']>, id: string, keep: Keep): Promise<{ name: string; files: Entry[] } | null> {
  const root = await orCancelled(pick({ id, mode: 'read' }));
  if (!root) return null;
  const out: Entry[] = [];
  const walk = async (d: DirHandle, at: string) => {
    for await (const h of d.values()) {
      if (!keep(h.name)) continue;
      const rel = at ? `${at}/${h.name}` : h.name;
      if (h.kind === 'directory') await walk(h, rel);
      else out.push({ rel, file: await h.getFile() });
    }
  };
  await walk(root, '');
  return { name: root.name, files: out };
}

/** Browsers without showDirectoryPicker (Firefox, Safari) pick a folder with a folder input: every file comes with
 * its path under the folder picked. */
function viaInput(page: PageWindow, keep: Keep): Promise<{ name: string; files: Entry[] } | null> {
  return new Promise((done) => {
    const input = page.document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.webkitdirectory = true;
    input.style.display = 'none';
    page.document.body.appendChild(input);
    const finish = (v: { name: string; files: Entry[] } | null) => {
      input.remove();
      done(v);
    };
    input.addEventListener('cancel', () => finish(null), { once: true });
    input.addEventListener(
      'change',
      () => {
        const all = Array.from(input.files ?? []);
        if (!all.length) return finish(null);
        // `film/compositions/a.json`: the folder picked is the first part
        const entries = all
          .map((file) => ({ rel: file.webkitRelativePath.split('/').slice(1).join('/'), file }))
          .filter((f) => f.rel && f.rel.split('/').every(keep));
        finish({ name: all[0].webkitRelativePath.split('/')[0], files: entries });
      },
      { once: true },
    );
    input.click();
  });
}
