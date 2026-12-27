// Run in a blank tab with the mirror advanced explicitly by the test.
import { exclusiveAfter, exclusiveDir } from '../../ops/history.ts';
import fs, { touched, written } from '../src/node/fs.ts';
import { boot, ensureProject, flush, local, PROJECT, resumeMirror, TRIES } from '../src/store.ts';

export async function exercise(seed: number, tab: string) {
  const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project');
  const names = Array.from({ length: 5 }, (_, i) => tab + i + '.txt');
  const expected = new Map<string, string>();
  const actions = ['add', 'edit', 'rename', 'delete', 'mirror'] as const;
  const trace: string[] = [];
  const seen = new Set<string>();
  let state = seed;
  function pick<T>(items: readonly T[]) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return items[Math.floor((state / 2 ** 32) * items.length)]!;
  }
  async function check() {
    await flush();
    for (const name of names) {
      const handle = await dir.getFileHandle(name).catch((e) => {
        if (e.name !== 'NotFoundError') throw e;
      });
      const actual = handle ? await (await handle.getFile()).text() : undefined;
      if (actual !== expected.get(name)) throw Error(JSON.stringify({ seed, tab, trace, name, actual }));
    }
  }
  for (let i = 0; i < 48; i++) {
    const free = names.filter((n) => !expected.has(n));
    const used = [...expected.keys()];
    const action = pick(actions.filter((a) => (a === 'mirror' || (a === 'add' ? free.length : used.length)) && (a !== 'rename' || free.length)));
    seen.add(action);
    const name = pick(action === 'add' ? free : used.length ? used : names);
    const path = PROJECT + '/' + name;
    trace.push(action + ' ' + name);
    if (action === 'mirror') await check();
    else if (action === 'delete') {
      fs.unlinkSync(path);
      expected.delete(name);
    } else if (action === 'rename') {
      const to = pick(free);
      trace.push('to ' + to);
      fs.renameSync(path, PROJECT + '/' + to);
      expected.set(to, expected.get(name)!);
      expected.delete(name);
    } else {
      fs.writeFileSync(path, String(i));
      expected.set(name, String(i));
    }
  }
  await check();
  if (seen.size !== actions.length) throw Error(JSON.stringify({ seed, tab, trace }));
  return Object.fromEntries(names.map((n) => [n, expected.get(n) ?? null]));
}

export async function deletionTest() {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga', { create: true });
  const dir = await root.getDirectoryHandle('project', { create: true });
  const sub = await dir.getDirectoryHandle('sub', { create: true });
  await sub.getFileHandle('old.txt', { create: true });
  await dir.getFileHandle('gone.txt', { create: true });
  await dir.getFileHandle('moga.json', { create: true });
  await dir.getFileHandle('unfinished.moga-tmp', { create: true });
  await boot();
  const bytes = File.prototype.arrayBuffer;
  let read = false;
  try {
    File.prototype.arrayBuffer = async function () {
      const data = await bytes.call(this);
      if (this.name === 'old.txt') {
        read = true;
        fs.rmSync(PROJECT + '/sub', { recursive: true, force: true });
      }
      return data;
    };
    await ensureProject(PROJECT);
  } finally {
    File.prototype.arrayBuffer = bytes;
  }
  if (!read || fs.existsSync(PROJECT + '/sub/old.txt')) throw Error('stale read');
  await flush();
  const gone = PROJECT + '/gone.txt';
  fs.unlinkSync(gone);
  const remove = FileSystemDirectoryHandle.prototype.removeEntry;
  try {
    FileSystemDirectoryHandle.prototype.removeEntry = async function (name, options) {
      if (name === 'gone.txt') throw new DOMException('busy', 'NoModificationAllowedError');
      return remove.call(this, name, options);
    };
    await flush();
    if (!touched.has(gone)) throw Error('lost retry');
  } finally {
    FileSystemDirectoryHandle.prototype.removeEntry = remove;
  }
  await flush();
  for (const name of ['gone.txt', 'unfinished.moga-tmp']) {
    await dir.getFileHandle(name).then(
      () => {
        throw Error(name);
      },
      (e) => {
        if (e.name !== 'NotFoundError') throw e;
      },
    );
  }
  await mergeAfterRetry(dir);
  return JSON.parse(await (await (await dir.getFileHandle('moga.json')).getFile()).text()).name;
}

/** Every file under a stored folder, with its text. */
async function textsIn(dir: FileSystemDirectoryHandle, at = '', files: Record<string, string> = {}) {
  for await (const [name, h] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (h.kind === 'directory') await textsIn(h as FileSystemDirectoryHandle, `${at}${name}/`, files);
    else files[at + name] = await (await (h as FileSystemFileHandle).getFile()).text();
  }
  return files;
}

/** A file and a folder trade places while another tab holds the files that were there: what storage has once the mirror
 * gave up on them, and once the other tab let go. */
export async function heldInTheWay() {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga', { create: true });
  const project = await root.getDirectoryHandle('project', { create: true });
  await boot();
  await ensureProject(PROJECT);
  const write = (file: string, text: string) => {
    fs.mkdirSync(`${PROJECT}/notes/${file}`.replace(/\/[^/]*$/, ''), { recursive: true });
    fs.writeFileSync(`${PROJECT}/notes/${file}`, text);
  };
  write('folder/in.txt', 'old');
  write('file', 'old');
  await flush();
  const notes = await project.getDirectoryHandle('notes');
  const hold = async (file: FileSystemFileHandle) =>
    (file as unknown as { createSyncAccessHandle(o: object): Promise<{ close(): void }> }).createSyncAccessHandle({ mode: 'read-only' });
  const others = [await hold(await notes.getFileHandle('file')), await hold(await (await notes.getDirectoryHandle('folder')).getFileHandle('in.txt'))];
  fs.rmSync(PROJECT + '/notes', { recursive: true });
  for (const f of ['folder', 'file/in.txt', 'before.txt']) write(f, 'new');
  for (let i = 0; i < TRIES; i++) await flush();
  write('later.txt', 'new');
  await flush();
  const unsaved = () => local.refusedIn(PROJECT);
  const seen = { held: await textsIn(notes), waiting: [...touched].filter((p) => p.startsWith(PROJECT)), unsaved: unsaved() };
  for (const h of others) h.close();
  resumeMirror();
  await flush();
  return { ...seen, after: await textsIn(notes), saved: !unsaved() };
}

/** A folder deleted and made again before the mirror runs: what storage holds of it after each write or removal there, the
 * last once the mirror has caught up. */
export async function madeAgain() {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga', { create: true });
  const project = await root.getDirectoryHandle('project', { create: true });
  await boot();
  await ensureProject(PROJECT);
  const write = (file: string, text: string) => {
    fs.mkdirSync(`${PROJECT}/notes/${file}`.replace(/\/[^/]*$/, ''), { recursive: true });
    fs.writeFileSync(`${PROJECT}/notes/${file}`, text);
  };
  for (const f of ['moga.json', 'a.txt', 'sub/deep.txt', 'folder/in.txt', 'file']) write(f, 'old');
  await flush();
  fs.rmSync(PROJECT + '/notes', { recursive: true });
  // a file where a folder was, and a folder where a file was
  for (const f of ['b.txt', 'folder', 'file/in.txt', 'moga.json']) write(f, 'new');
  const stored: Record<string, string>[] = [];
  const look = async () => void stored.push(await textsIn(await project.getDirectoryHandle('notes')));
  const { removeEntry } = FileSystemDirectoryHandle.prototype;
  const { close } = FileSystemWritableFileStream.prototype;
  try {
    FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
      await removeEntry.apply(this, args);
      await look();
    };
    FileSystemWritableFileStream.prototype.close = async function () {
      await close.call(this);
      await look();
    };
    await flush();
  } finally {
    FileSystemDirectoryHandle.prototype.removeEntry = removeEntry;
    FileSystemWritableFileStream.prototype.close = close;
  }
  await look();
  return stored;
}

export async function reopen(names: string[]) {
  const listeners = written.size;
  await boot();
  await ensureProject(PROJECT);
  if (written.size !== listeners) throw Error('listener retained');
  return Object.fromEntries(
    names.map((n) => {
      const path = PROJECT + '/' + n;
      return [n, fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : null];
    }),
  );
}

async function mergeAfterRetry(dir: FileSystemDirectoryHandle) {
  const path = PROJECT + '/edit.json';
  const edit = (b: number) => fs.writeFileSync(path, JSON.stringify({ a: 0, b }));
  edit(0);
  await flush();
  const file = await dir.getFileHandle('edit.json');
  const writer = await file.createWritable();
  await writer.write(JSON.stringify({ a: 1, b: 0 }));
  await writer.close();
  const create = FileSystemFileHandle.prototype.createWritable;
  let attempts = 0;
  try {
    await exclusiveDir(PROJECT, async () => {
      edit(1);
      await flush();
      if (JSON.parse(fs.readFileSync(path, 'utf8')).a !== 0) throw Error('delivery entered an edit');
      edit(2);
      FileSystemFileHandle.prototype.createWritable = async function (...args) {
        if (this.name === 'edit.json') {
          attempts++;
          throw new DOMException('full', 'QuotaExceededError');
        }
        return create.apply(this, args);
      };
      for (let i = 0; i <= TRIES; i++) await flush();
    });
  } finally {
    FileSystemFileHandle.prototype.createWritable = create;
  }
  if (attempts !== TRIES || touched.has(path)) throw Error('retry budget');
  resumeMirror();
  await flush();
  await exclusiveAfter(PROJECT, () => {});
  for (const text of [fs.readFileSync(path, 'utf8'), await (await file.getFile()).text()]) {
    const data = JSON.parse(text);
    if (data.a !== 1 || data.b !== 2) throw Error('lost edit ' + text);
  }
}
