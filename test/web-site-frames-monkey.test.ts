// The frames every project keeps in browser storage, as one cache for the site (web/src/site-frames.ts): with storage
// full they make room for a document of any project, the project opened longest ago first, and nothing else is ever
// removed. Random writes, reads and openings over a stand-in for the browser's storage whose files are only sizes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeWithFrameEviction } from '../web/src/opfs-baked.ts';
import { keepFrames, RECENT_MS, type FrameUse } from '../web/src/site-frames.ts';

/** A repeatable random stream (mulberry32). */
function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const MIB = 2 ** 20;
const FRAME = /^(project|home\/(?:\.moga\/)?projects\/[^/]+)\/out\/baked\/(pages|engine)\/[0-9a-f]{32}\.rgba\.z$/;
const frame = (project: string, kind: string, n: number) => `${project}/out/baked/${kind}/${n.toString(16).padStart(32, '0')}.rgba.z`;

/** Browser storage of `room` bytes: files by path, each a size and a time. */
class Storage {
  files = new Map<string, { size: number; at: number }>();
  removed: string[] = [];
  locked = new Set<string>();
  room: number;
  constructor(room: number) {
    this.room = room;
  }
  used = () => [...this.files.values()].reduce((n, f) => n + f.size, 0);
  write(path: string, size: number, at = Date.now()) {
    if (this.used() - (this.files.get(path)?.size ?? 0) + size > this.room) throw new DOMException('full', 'QuotaExceededError');
    this.files.set(path, { size, at });
  }
  dir(prefix = ''): FileSystemDirectoryHandle {
    return {
      getDirectoryHandle: async (name: string) => {
        if (![...this.files.keys()].some((p) => p.startsWith(`${prefix}${name}/`))) throw new DOMException('no folder', 'NotFoundError');
        return this.dir(`${prefix}${name}/`);
      },
      removeEntry: async (name: string) => {
        if (this.locked.has(prefix + name)) throw new DOMException('another tab reads it', 'NoModificationAllowedError');
        assert.ok(this.files.delete(prefix + name), `${prefix}${name} is there`);
        this.removed.push(prefix + name);
      },
      [Symbol.asyncIterator]: () => this.list(prefix),
    } as unknown as FileSystemDirectoryHandle;
  }
  async *list(prefix: string) {
    const names = new Map<string, boolean>();
    for (const p of this.files.keys()) if (p.startsWith(prefix)) names.set(p.slice(prefix.length).split('/')[0]!, p.slice(prefix.length).includes('/'));
    for (const [name, folder] of names)
      yield [
        name,
        folder
          ? { kind: 'directory' }
          : { kind: 'file', getFile: async () => ({ size: this.files.get(prefix + name)!.size, lastModified: this.files.get(prefix + name)!.at }) },
      ];
  }
}
const use = (o: Partial<FrameUse> = {}): FrameUse => ({ openedAt: () => '', readAt: () => undefined, busy: () => false, discard: () => {}, ...o });
const OLD = Date.now() - 2 * RECENT_MS;

test("another project's frames make room for a document, and its own stay", async () => {
  const s = new Storage(200 * MIB);
  for (let i = 0; i < 100; i++) s.write(frame('home/.moga/projects/a', 'engine', i), MIB, OLD);
  for (let i = 0; i < 99; i++) s.write(frame('home/.moga/projects/b', 'engine', i), MIB, OLD);
  const mine = 'home/.moga/projects/b/moga.json';
  const opened: Record<string, string> = { 'home/.moga/projects/a': '2026-01-01', 'home/.moga/projects/b': '2026-02-01' };
  assert.ok(await writeWithFrameEviction(s.dir(), mine, 2 * MIB, async () => s.write(mine, 2 * MIB), use({ openedAt: (p) => opened[p] ?? '' })));
  assert.ok(s.files.has(mine));
  assert.ok(s.removed.length && s.removed.every((p) => p.startsWith('home/.moga/projects/a/')));
});

test('a write refused for another reason, or with no frame to give, is not tried again', async () => {
  for (const [error, path] of [
    [new Error('permission denied'), 'project/moga.json'],
    [new DOMException('full', 'QuotaExceededError'), 'project/moga.json'],
    [new DOMException('full', 'QuotaExceededError'), 'project/nested/out/baked/pages/' + '1'.repeat(32) + '.rgba.z'],
  ] as const) {
    const s = new Storage(MIB);
    s.write('project/media/a.mp4', MIB, OLD);
    let tries = 0;
    const write = async () => {
      tries++;
      throw error;
    };
    await assert.rejects(writeWithFrameEviction(s.dir(), path, 1, write, use()), error);
    assert.equal(tries, 1);
    assert.deepEqual(s.removed, []);
  }
});

test('random writes, reads and openings: documents are kept while a frame can give way, and only frames ever go', async () => {
  let refusedDocs = 0;
  let madeRoom = 0;
  let droppedFrames = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const rng = mulberry32(seed);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)]!;
    const s = new Storage((100 + Math.floor(rng() * 400)) * MIB);
    const projects = ['project', 'home/projects/old', 'home/.moga/projects/a', 'home/.moga/projects/b'];
    const opened = new Map<string, string>();
    const read = new Map<string, number>();
    const busy = new Set<string>();
    const kept = new Map<string, number>(); // what is not a frame, by its size as last stored
    let clock = 0;
    for (let step = 0; step < 60; step++) {
      const project = pick(projects);
      const discarded: string[] = [];
      const u: FrameUse = {
        openedAt: (p) => opened.get(p) ?? '',
        readAt: (p) => read.get(p),
        busy: (p) => busy.has(p),
        discard: (p) => void (discarded.push(p), read.delete(p)),
      };
      const before = new Map(s.files);
      s.removed = [];
      const act = rng();
      const say = `seed ${seed} step ${step}`;
      const frames = () => [...s.files.keys()].filter((p) => FRAME.test(p));
      const recent = (p: string) => Date.now() - Math.max(before.get(p)?.at ?? 0, read.get(p) ?? 0) < RECENT_MS;
      let inUseMayGo = false;
      if (act < 0.1) opened.set(project, String(++clock).padStart(4, '0'));
      else if (act < 0.2 && frames().length) read.set(pick(frames()), Date.now());
      else if (act < 0.25 && frames().length) busy.add(pick(frames()));
      else if (act < 0.3) busy.clear();
      else if (act < 0.35 && frames().length) s.locked.add(pick(frames()));
      else if (act < 0.7) {
        const path = frame(project, pick(['pages', 'engine']), Math.floor(rng() * 40));
        const size = Math.ceil(rng() * 40) * MIB;
        const at = rng() < 0.3 ? Date.now() : OLD - Math.floor(rng() * 1e6);
        const stored = await writeWithFrameEviction(s.dir(), path, size, async () => s.write(path, size, at), u);
        if (!stored) {
          droppedFrames++;
          assert.ok(busy.has(path) || discarded.includes(path), say);
        }
        discarded.splice(0, discarded.length, ...discarded.filter((p) => p !== path || s.removed.includes(p)));
      } else if (act < 0.9) {
        const path = `${pick([project, 'home'])}/${pick(['moga.json', 'media/clip.mp4', 'compositions/main.tsx', 'out/export.mp4'])}`;
        const size = Math.ceil(rng() * 60) * MIB;
        inUseMayGo = true;
        try {
          assert.ok(await writeWithFrameEviction(s.dir(), path, size, async () => s.write(path, size), u), say);
          kept.set(path, size);
          if (s.removed.length) madeRoom++;
        } catch (e) {
          refusedDocs++;
          assert.equal((e as Error).name, 'QuotaExceededError', say);
          // every frame that could go has gone
          assert.deepEqual(
            frames().filter((p) => !busy.has(p) && !s.locked.has(p)),
            [],
            say,
          );
        }
      } else {
        const most = Math.floor(rng() * 200) * MIB;
        await keepFrames(s.dir(), most, 0, u);
        const held = frames().reduce((n, p) => n + s.files.get(p)!.size, 0);
        assert.ok(held <= most || frames().every((p) => busy.has(p) || s.locked.has(p) || recent(p)), say);
      }
      for (const [p, size] of kept) assert.equal(s.files.get(p)?.size, size, `${say}: ${p} is as it was stored`);
      assert.deepEqual(discarded.sort(), [...s.removed].sort(), `${say}: what left storage leaves memory`);
      for (const p of s.removed) {
        assert.ok(FRAME.test(p) && !busy.has(p), `${say}: ${p}`);
        if (!inUseMayGo) assert.ok(!recent(p), `${say}: ${p} is in use`);
      }
      // no project opened later gave a frame while one opened before it still had one to give
      const rank = (p: string) => opened.get(FRAME.exec(p)![1]!) ?? '';
      const last = s.removed
        .filter((p) => !recent(p))
        .map(rank)
        .sort()
        .at(-1);
      if (last !== undefined)
        for (const p of frames())
          if (before.get(p) === s.files.get(p) && !busy.has(p) && !s.locked.has(p) && !recent(p)) assert.ok(rank(p) >= last, `${say}: ${p} was to go first`);
    }
  }
  assert.ok(refusedDocs && madeRoom && droppedFrames, `each happened: ${refusedDocs} refused, ${madeRoom} made room, ${droppedFrames} dropped`);
});
