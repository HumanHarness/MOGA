// Run in the workers of two blank tabs that have the same project open: large files one makes, writes over and deletes
// while the other reads them from storage (shared-files.ts, let-go.ts).
import fs, { touched } from '../src/node/fs.ts';
import { handleOf } from '../src/node/handles.ts';
import { boot, ensureProject, flush, local, PROJECT, resumeMirror, writeInStorage } from '../src/store.ts';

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
const actions = ['make', 'make', 'write', 'delete', 'folder', 'read', 'wait'] as const;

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
    else if (action === 'folder') fs.rmSync(OUT, { recursive: true, force: true });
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

const said = (b: Uint8Array) => `${b.length} of ${b[0]}${b.every((v) => v === b[0]) ? '' : ' mixed'}`;

/** The shared files as this tab reads them and as storage has them, which of the large ones it holds in memory, and
 * whether something is only here. */
export async function sharedNow() {
  resumeMirror();
  await flush();
  const here: Record<string, string> = {};
  const inMemory: string[] = [];
  for (const n of names) {
    if (!fs.existsSync(`${OUT}/${n}`)) continue;
    here[n] = said(fs.readFileSync(`${OUT}/${n}`) as Uint8Array);
    if (!handleOf(`${OUT}/${n}`)) inMemory.push(n);
  }
  const stored: Record<string, string> = {};
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
  const out = await (await root.getDirectoryHandle('project')).getDirectoryHandle('out').catch(() => null);
  if (out)
    for await (const [name, h] of out as unknown as AsyncIterable<[string, FileSystemFileHandle]>)
      stored[name] = said(new Uint8Array(await (await h.getFile()).arrayBuffer()));
  return { here, stored, inMemory, unsaved: local.refusedIn(PROJECT) || [...touched].some((p) => p.startsWith(PROJECT)) };
}
