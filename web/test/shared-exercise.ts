// Run in the workers of two blank tabs that have the same project open: large files one makes, writes over and deletes
// while the other reads them from storage (shared-files.ts, let-go.ts).
import fs, { touched } from '../src/node/fs.ts';
import { handleOf } from '../src/node/handles.ts';
import { acknowledgement, captureEdits } from '../src/acknowledge.ts';
import { boot, ensureProject, flush, HOME, local, mirror, PROJECT, resumeMirror, writeInStorage } from '../src/store.ts';

// sched: exempt the size a file is left in storage from, which the files here are larger than
const MIB = 1 << 20;
const OUT = PROJECT + '/out';

export async function openShared() {
  await boot();
  await ensureProject(PROJECT);
}

/** Makes a film straight in storage, a MiB at a time, every byte of it `fill`. */
export async function makeShared(name: string, mib: number, fill: number) {
  await writeInStorage(
    `${OUT}/${name}`,
    async (put) => {
      for (let i = 0; i < mib; i++) {
        put(new Uint8Array(MIB).fill(fill), i * MIB);
        await Promise.resolve();
      }
    },
    (run) => run(),
  );
  await flush();
}

const names = ['a.mp4', 'b.mp4', 'c.wav'];
const actions = ['make', 'make', 'write', 'delete', 'folder', 'copy', 'read', 'wait'] as const;

/** One tab's part: random work on files the other tab works on at the same time. What a read gives is one whole file, or
 * is refused while the file is let go for the other tab. */
export async function shareFiles(seed: number) {
  let state = seed;
  const upTo = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  const trace: string[] = [];
  for (let i = 0; i < 30; i++) {
    const action = actions[upTo(actions.length)]!;
    const name = names[upTo(names.length)]!;
    const abs = `${OUT}/${name}`;
    const fill = 1 + upTo(255);
    trace.push(`${action} ${name} ${fill}`);
    if (action === 'make')
      await makeShared(name, 1 + upTo(3), fill).catch((e: Error) => {
        // its folder went while it was made, or is just being removed by the other tab
        if (!/was deleted/.test(e.message) && !['NotFoundError', 'NoModificationAllowedError'].includes(e.name)) throw e;
      });
    else if (action === 'write') {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(abs, new Uint8Array(MIB + upTo(MIB)).fill(fill));
    } else if (action === 'delete') fs.rmSync(abs, { force: true });
    else if (action === 'copy') {
      // a folder copied in: the mirror hears of the whole folder, films in storage and all
      fs.mkdirSync('/from', { recursive: true });
      fs.writeFileSync('/from/c.wav', new Uint8Array(MIB + upTo(MIB)).fill(fill));
      fs.cpSync('/from', OUT, { recursive: true });
    } else if (action === 'folder') fs.rmSync(OUT, { recursive: true, force: true });
    else if (action === 'read' && fs.existsSync(abs)) {
      try {
        const b = fs.readFileSync(abs) as Uint8Array;
        if (!b.length || b.some((v) => v !== b[0])) throw Error(JSON.stringify({ seed, why: `${name} read as ${b.length} bytes`, trace }));
      } catch (e) {
        if ((e as { code?: string }).code !== 'ENOTSUP') throw e;
      }
    } else await new Promise((resolve) => setTimeout(resolve, upTo(20)));
    if (upTo(3) === 0) await flush();
  }
  await flush();
  return trace;
}

/** This tab is asked for a film while its own mirror of the folder the film is in waits for the storage lock, so the
 * mirror comes to it before it is taken up again: which files that mirror wrote, and how the film is left. */
export async function askedMidway(name: string) {
  const wrote: string[] = [];
  const create = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = function (...args) {
    wrote.push(this.name);
    return create.apply(this, args);
  };
  const other = new BroadcastChannel('moga-let-go');
  try {
    let mirrored: Promise<void> | undefined;
    await navigator.locks.request('moga-opfs', async () => {
      fs.mkdirSync('/from', { recursive: true });
      fs.writeFileSync('/from/c.wav', new Uint8Array(MIB).fill(9));
      fs.cpSync('/from', OUT, { recursive: true });
      mirrored = flush();
      // in line for the lock before the film is asked for
      while (!(await navigator.locks.query()).pending?.length) await new Promise((resolve) => setTimeout(resolve, 5));
      const gone = new Promise((resolve) => (other.onmessage = resolve));
      other.postMessage({ tab: 'another', ask: `${OUT}/${name}` });
      await gone;
    });
    await mirrored;
  } finally {
    other.close();
    FileSystemFileHandle.prototype.createWritable = create;
  }
  return { wrote, now: await sharedNow() };
}

// a project's file, one of the MOGA home, and a film left in storage: each is taken in its own way
const told = [`${PROJECT}/told.txt`, `${HOME}/told.json`, `${OUT}/a.mp4`];

/** An operation of this tab, going on until it has heard the files the other tab stores meanwhile (tellShared): whether
 * its own write is said to be stored, and how storage has it then. */
export async function heardMidway() {
  const { changes } = await captureEdits(mirror.capture)(async () => {
    fs.writeFileSync(`${PROJECT}/own.txt`, 'own');
    while (!told.every((p) => fs.existsSync(p))) await new Promise((resolve) => setTimeout(resolve, 5));
  });
  const saved = await acknowledgement(mirror)(true, changes).then(
    () => true,
    () => false,
  );
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
  const own = await (await (await root.getDirectoryHandle('project')).getFileHandle('own.txt')).getFile();
  return { saved, own: await own.text() };
}
export async function tellShared() {
  fs.writeFileSync(told[0]!, 'told');
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(told[1]!, '{}');
  await makeShared('a.mp4', 3, 1);
}

const said = (b: Uint8Array) => `${b.length} of ${b[0]}${b.every((v) => v === b[0]) ? '' : ' mixed'}`;

/** The shared files as this tab reads them and as storage has them, which of the large ones it holds in memory, and
 * whether something is only here. */
export async function sharedNow() {
  resumeMirror();
  await flush();
  const here: Record<string, string> = {};
  const inMemory: string[] = [];
  let waiting = false;
  for (const n of names) {
    if (!fs.existsSync(`${OUT}/${n}`)) continue;
    try {
      here[n] = said(fs.readFileSync(`${OUT}/${n}`) as Uint8Array);
    } catch (e) {
      // let go for the other tab just now, and to be taken up again: not settled yet
      if ((e as { code?: string }).code !== 'ENOTSUP') throw e;
      here[n] = 'let go';
      waiting = true;
    }
    if (!handleOf(`${OUT}/${n}`)) inMemory.push(n);
  }
  const stored: Record<string, string> = {};
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
  const out = await (await root.getDirectoryHandle('project')).getDirectoryHandle('out').catch(() => null);
  if (out)
    for await (const [name, h] of out as unknown as AsyncIterable<[string, FileSystemFileHandle]>)
      stored[name] = said(new Uint8Array(await (await h.getFile()).arrayBuffer()));
  return { here, stored, inMemory, unsaved: waiting || local.refusedIn(PROJECT) || [...touched].some((p) => p.startsWith(PROJECT)) };
}
