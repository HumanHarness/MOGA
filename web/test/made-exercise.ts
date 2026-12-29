// Run in a worker of a blank tab, where files are made straight in browser storage through sync handles (store.ts
// writeInStorage), with the mirror advanced explicitly by the test.
import fs from '../src/node/fs.ts';
import { boot, ensureProject, flush, PROJECT, writeInStorage } from '../src/store.ts';

// sched: exempt the size a file is left in storage from, which the files here are made on either side of
const MIB = 1 << 20;

/** A film whole but not in its place yet, waiting for the storage lock, when its folder is deleted and made again: how it
 * ended, and what storage has in the folder. */
export async function deletedWaiting() {
  await boot();
  await ensureProject(PROJECT);
  const out = PROJECT + '/out';
  fs.mkdirSync(out, { recursive: true });
  const begun = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  const ended = writeInStorage(
    out + '/film.mp4',
    async (put) => {
      begun.resolve();
      await held.promise;
      put(new Uint8Array(2 * MIB), 0);
    },
    (run) => run(),
  ).then(
    () => 'made',
    (e: Error) => e.message,
  );
  await begun.promise;
  await navigator.locks.request('moga-opfs', async () => {
    held.resolve();
    // in line for the lock: every byte is written
    while (!(await navigator.locks.query()).pending?.length) await new Promise((resolve) => setTimeout(resolve, 5));
    fs.rmSync(out, { recursive: true });
    fs.mkdirSync(out);
    fs.writeFileSync(out + '/new.txt', 'new');
  });
  const how = await ended;
  await flush();
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
  const dir = await (await root.getDirectoryHandle('project')).getDirectoryHandle('out');
  const stored: string[] = [];
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) stored.push(name);
  return { how, stored };
}

/** Makes, makes again, stops, writes over and deletes files in random order, some deleted while they are being made,
 * each checked against what was asked for: the same bytes in storage and as the tab reads them, nothing written twice,
 * and nothing left behind. */
export async function makeFiles(seed: number) {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga', { create: true });
  const project = await root.getDirectoryHandle('project', { create: true });
  await boot();
  await ensureProject(PROJECT);
  const out = PROJECT + '/out';
  const names = ['long.mp4', 'short.mp4', 'sound.wav'];
  const expected = new Map<string, Uint8Array>();
  const trace: string[] = [];
  const seen = new Set<string>();
  let state = seed;
  const upTo = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  const fail = (why: string) => {
    throw Error(JSON.stringify({ seed, why, trace }));
  };
  const some = (big: boolean) => {
    const b = new Uint8Array(big ? MIB + upTo(MIB) : 1 + upTo(MIB / 2));
    for (let i = 0; i < b.length; i += 97) b[i] = upTo(256);
    return b;
  };
  // each file the mirror writes whole, by name
  let rewritten: string[] = [];
  const create = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = function (...args) {
    rewritten.push(this.name);
    return create.apply(this, args);
  };
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  async function check() {
    await flush();
    const dir = await project.getDirectoryHandle('out').catch(() => null);
    const there: string[] = [];
    if (dir) for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) there.push(name);
    if (there.sort().join() !== [...expected.keys()].sort().join()) fail(`storage has ${there.join()}`);
    for (const [name, want] of expected) {
      if (!same(new Uint8Array(await (await (await dir!.getFileHandle(name)).getFile()).arrayBuffer()), want)) fail(`${name} in storage`);
      if (!same(fs.readFileSync(`${out}/${name}`) as Uint8Array, want)) fail(`${name} as the tab reads it`);
    }
  }
  /** Its pieces out of order, its first bytes written last, as a film's index is. */
  async function make(name: string, bytes: Uint8Array, midway: () => void = () => {}) {
    let heard = 0;
    await writeInStorage(
      `${out}/${name}`,
      async (put) => {
        const head = 1 + upTo(bytes.length);
        for (let at = head; at < bytes.length;) {
          const n = 1 + upTo(MIB / 2);
          put(bytes.subarray(at, at + n), at);
          at += n;
          await Promise.resolve();
        }
        midway();
        put(bytes.subarray(0, head), 0);
      },
      (run) => {
        heard++;
        run();
      },
    );
    if (heard !== 1) fail(`${name} told ${heard} times`);
  }
  const actions = ['make', 'make', 'stop', 'write', 'delete', 'deleteMidway', 'held'] as const;
  try {
    for (let i = 0; i < 40; i++) {
      const action = actions[upTo(actions.length)]!;
      const name = names[upTo(names.length)]!;
      trace.push(`${action} ${name}`);
      seen.add(action);
      if (action === 'make') {
        const big = name === 'long.mp4';
        const bytes = some(big);
        rewritten = [];
        await make(name, bytes);
        expected.set(name, bytes);
        await check();
        if (big && rewritten.includes(name)) fail('written to storage a second time');
      } else if (action === 'held') {
        // another tab reads the file there, so nothing can take its place yet: this tab has the new one all the same,
        // and storage once the other lets go
        if (!expected.has(name)) continue;
        await check();
        const file = await (await project.getDirectoryHandle('out')).getFileHandle(name);
        const open = file as unknown as { createSyncAccessHandle(o: object): Promise<{ close(): void }> };
        const other = await open.createSyncAccessHandle({ mode: 'read-only' });
        const bytes = some(true);
        await make(name, bytes);
        expected.set(name, bytes);
        if (!same(fs.readFileSync(`${out}/${name}`) as Uint8Array, bytes)) fail(`${name} while another tab reads the old one`);
        other.close();
        await check();
      } else if (action === 'stop') {
        const stopped = new Error('stopped');
        const got = await make(name, some(true), () => {
          throw stopped;
        }).catch((e: unknown) => e);
        if (got !== stopped) fail(`stopped with ${String(got)}`);
      } else if (action === 'write') {
        const bytes = some(upTo(2) === 0);
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(`${out}/${name}`, bytes);
        expected.set(name, bytes);
      } else if (action === 'delete') {
        fs.rmSync(`${out}/${name}`, { force: true });
        expected.delete(name);
      } else {
        // its folder goes while it is being made: neither comes back
        fs.mkdirSync(out, { recursive: true });
        const ended = await make(name, some(true), () => fs.rmSync(out, { recursive: true, force: true })).then(
          () => false,
          () => true,
        );
        if (!ended) fail('made in a folder that went');
        expected.clear();
      }
      if (upTo(3) === 0) await check();
    }
    await check();
  } finally {
    FileSystemFileHandle.prototype.createWritable = create;
  }
  return { steps: trace.length, seen: [...seen].sort() };
}
