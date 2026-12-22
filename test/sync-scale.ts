// What a large project's cloud saves, opens and live joins cost, against the Hub's Worker in this process (hub/local.ts,
// as test/monkey-cloud.test.ts uses it): the transfers counted at the client's fetch (bytes each way, and each chunk's
// GETs and PUTs, so a chunk fetched or sent twice shows), and the process's memory sampled while a step runs. The
// Hub's bucket is kept on disk here, so the stored project is not in this process's memory and its peaks are the
// client's (the Worker still holds a chunk's request body while it stores it, ≤ 32 MiB at a time).
// Used by scripts/bench-sync-open.ts and test/large-project-sync.test.ts.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, serve } from '../hub/local.ts';
import type { RawR2 } from '../hub/at-rest.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { joinedAs, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import { keepRoomBytes } from '../hub/space.ts';
import type { Env } from '../hub/worker.ts';
import type { Applied, Files } from '../core/sync-patch.ts';
import { cancelDownload, listDownloads } from '../ops/download.ts';
import { hubMedia, LiveSync, type Agreed, type CopyRecord, type Socket } from '../ops/live-sync.ts';
import { setUpload } from '../ops/media-ids.ts';

export const OWNER = 'user_ana';
export const TOKEN = `mh_${OWNER}.${'0'.repeat(64)}`;

/** R2 on disk, one file per key (the bucket of hub/local.ts r2(), which keeps its bytes in memory). */
export function diskR2(root: string): RawR2 & { keys: () => string[]; file: (k: string) => string } {
  const meta = new Map<string, Record<string, string> | undefined>();
  const file = (k: string) => path.join(root, encodeURIComponent(k));
  fs.mkdirSync(root, { recursive: true });
  const keys = () =>
    fs
      .readdirSync(root)
      .map((n) => decodeURIComponent(n))
      .sort();
  return {
    get: async (k, o) => {
      if (!fs.existsSync(file(k))) return null;
      const b = fs.readFileSync(file(k));
      const part = o?.range ? b.subarray(o.range.offset, o.range.length === undefined ? undefined : o.range.offset + o.range.length) : b;
      return {
        arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.length) as ArrayBuffer,
        size: b.length,
        customMetadata: meta.get(k),
      };
    },
    head: async (k) => (fs.existsSync(file(k)) ? { size: fs.statSync(file(k)).size } : null),
    put: async (k, v, o) => {
      fs.writeFileSync(file(k), new Uint8Array(v as unknown as ArrayBuffer));
      meta.set(k, o?.customMetadata);
    },
    delete: async (k) => {
      for (const x of Array.isArray(k) ? k : [k]) {
        fs.rmSync(file(x), { force: true });
        meta.delete(x);
      }
    },
    list: async (o) => {
      const all = keys().filter((k) => k.startsWith(o.prefix ?? ''));
      const from = o.cursor ? all.indexOf(o.cursor) : 0;
      const page = all.slice(from, from + (o.limit ?? 1000));
      const next = all[from + page.length];
      return { objects: page.map((key) => ({ key, customMetadata: meta.get(key) })), truncated: !!next, cursor: next };
    },
    keys,
    file,
  };
}

/** What crossed the client's fetch: bytes each way, per chunk its GETs and PUTs, and the most chunk downloads on their
 * way at once (from the request until its body is read to the end, or dropped). */
export type Traffic = { up: number; down: number; requests: number; gets: Map<string, number>; puts: Map<string, number>; mostGets: number };
const fresh = (): Traffic => ({ up: 0, down: 0, requests: 0, gets: new Map(), puts: new Map(), mostGets: 0 });
/** Chunk requests past the first for the same chunk. */
export const repeats = (m: Map<string, number>) => [...m.values()].reduce((n, c) => n + Math.max(0, c - 1), 0);

/** Peak memory while it runs: sampled every 10 ms and at its ends. */
export type Peak = { rssMB: number; heapMB: number; buffersMB: number };
export function sampler() {
  const mb = (n: number) => Math.round((n / 1024 / 1024) * 10) / 10;
  let p = { rss: 0, heap: 0, buffers: 0 };
  const take = () => {
    const m = process.memoryUsage();
    p = { rss: Math.max(p.rss, m.rss), heap: Math.max(p.heap, m.heapUsed), buffers: Math.max(p.buffers, m.arrayBuffers) };
  };
  take();
  const timer = setInterval(take, 10);
  return {
    stop(): Peak {
      take();
      clearInterval(timer);
      return { rssMB: mb(p.rss), heapMB: mb(p.heap), buffersMB: mb(p.buffers) };
    },
  };
}

/** A Hub in this process, its bucket on disk under a new folder, and one signed-in person. Sets MOGA_HUB_URL and
 * MOGA_HUB_TOKEN for this process's cloud operations; traffic counts their requests from now on. */
export async function scaleHub() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-scale-hub-'));
  const bucket = diskR2(path.join(root, 'r2'));
  const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
  const { server, url } = await serve(env);
  const old = { url: process.env.MOGA_HUB_URL, token: process.env.MOGA_HUB_TOKEN };
  process.env.MOGA_HUB_URL = url;
  process.env.MOGA_HUB_TOKEN = TOKEN;
  await seedPerson(env, OWNER, 'Ana', null);
  await seedSession(env, OWNER, TOKEN);
  let traffic = fresh();
  let getting = 0;
  const real = globalThis.fetch;
  const chunk = (u: string) => /\/v1\/chunks\/(sha256-[0-9a-f]{64})/.exec(u)?.[1];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const body = init?.body;
    const t = traffic;
    t.requests++;
    if (typeof body === 'string') t.up += Buffer.byteLength(body);
    else if (body instanceof Uint8Array) t.up += body.byteLength;
    const c = chunk(u);
    if (c && method === 'PUT') t.puts.set(c, (t.puts.get(c) ?? 0) + 1);
    if (c && method === 'GET') t.gets.set(c, (t.gets.get(c) ?? 0) + 1);
    const get = !!c && method === 'GET';
    let open = get;
    const end = () => void (open && ((open = false), getting--));
    if (get) traffic.mostGets = Math.max(traffic.mostGets, ++getting);
    let res: Response;
    try {
      res = await real(input, init);
    } catch (e) {
      end();
      throw e;
    }
    const n = Number(res.headers.get('content-length'));
    if (Number.isFinite(n)) t.down += n;
    if (!get || !res.body) return (end(), res);
    const counted = res.body.pipeThrough(new TransformStream({ flush: end, cancel: end } as Transformer));
    init?.signal?.addEventListener('abort', end);
    return new Response(counted, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
  return {
    env,
    url,
    bucket,
    /** what was counted since the last take, still counting */
    now: () => traffic,
    /** what was counted since the last take, and counting starts again */
    take(): Traffic {
      const t = traffic;
      traffic = fresh();
      return t;
    },
    async close() {
      globalThis.fetch = real;
      await new Promise((r) => server.close(r));
      process.env.MOGA_HUB_URL = old.url;
      process.env.MOGA_HUB_TOKEN = old.token;
      if (old.url === undefined) delete process.env.MOGA_HUB_URL;
      if (old.token === undefined) delete process.env.MOGA_HUB_TOKEN;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** A live room in memory for a cloud project, keeping its media's chunks in the Hub's space as the Durable Object does
 * (as test/live-sync-media.test.ts builds it). */
export function scaleRoom(env: Env, room: string) {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  const log: Applied[] = [];
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log.push(structuredClone(applied));
    },
    since: async (rev) => log.filter((a) => a.rev > rev),
    bytes: (added, gone) => keepRoomBytes(env, room, OWNER, added, gone),
  });
  const joined = new Set<Socket>();
  let chain = Promise.resolve();
  let n = 0;
  const connect = (): Socket => {
    const id = `c${++n}`;
    let name = id;
    const s: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      close: () => void joined.delete(s),
      send: (text) => {
        const m = JSON.parse(text) as ToRoom;
        chain = chain.then(async () => {
          const out = await core.receive(m.t === 'hello' ? id : name, { id: OWNER, admin: false }, m);
          if (m.t === 'hello') name = joinedAs(out) ?? id;
          if (m.t === 'hello') joined.add(s);
          for (const { to, msg } of out)
            for (const x of to === 'all' ? [...joined] : [s])
              if (joined.has(x)) setTimeout(() => x.onmessage?.({ data: JSON.stringify(msg satisfies FromRoom) }), 0);
        });
      },
    };
    setTimeout(() => s.onopen?.(), 0);
    return s;
  };
  return { connect, files: () => saved.files, rev: () => saved.rev };
}

/** One device's live copy of dir in the room, as the app makes it, with its record kept where the app keeps it (what it
 * last told the room and agreed with it), so a process started again starts from it. lazy: the web version's, which
 * leaves other devices' media in the cloud until asked. */
export function scaleCopy(room: ReturnType<typeof scaleRoom>, id: string, dir: string, lazy = false) {
  let socket: Socket | undefined;
  let copy: CopyRecord | undefined;
  let agreed: Agreed | undefined;
  const begin = (): LiveSync => {
    const s: LiveSync = new LiveSync(dir, id, {
      token: () => TOKEN,
      connect: () => (socket = room.connect()),
      gather: 0,
      copy,
      agreed,
      keep: async (c) => void (copy = structuredClone(c)),
      onAgreed: (a) => void (agreed = structuredClone(a)),
      media: hubMedia(
        id,
        async (rel, u) => {
          if (setUpload(s.dir, rel, u)) s.noteWrite(path.join(s.dir, 'library', 'media.json'));
        },
        lazy,
        undefined,
        dir,
      ),
    }).start();
    return s;
  };
  let sync = begin();
  return {
    dir,
    get sync() {
      return sync;
    },
    /** the network drops the copy's connection to the room (its downloads go on): it connects again by itself */
    drop() {
      const s = socket;
      s?.close();
      s?.onclose?.();
    },
    /** the copy stops and starts again, as the app's copy does when its link was paused after long offline
     * (live_sync_reconnect) or its account changed back: the same copy, so a download still on its way is not asked for
     * twice. A process killed and started again is not this: its downloads die with it (a part chunk resumes from disk,
     * download.ts; the chunks of a file not yet whole are fetched again) */
    async restart() {
      sync.stop();
      sync.start();
    },
    /** the process is killed and started again: its downloads end with it (here: cancelled, their part chunk dropped;
     * a killed process leaves it on disk, download.ts, and resumes it), and the new one starts from the kept record */
    async rerun() {
      const old = sync;
      old.stop();
      const going = () => listDownloads().filter((d) => d.status === 'downloading' || d.status === 'retrying' || d.status === 'checking');
      for (const d of going()) cancelDownload(d.id);
      // gone before the next process starts, as a killed process's are: none of its downloads is joined, and none it had
      // begun (its turn taken, its request not yet sent) asks for anything after it
      await until(() => !going().length, 'the killed downloads end');
      await old.idle();
      sync = begin();
    },
    stop: () => sync.stop(),
  };
}

/** A file's sha256, read a MiB at a time. */
export function sha256(abs: string): string {
  const h = crypto.createHash('sha256');
  const b = Buffer.alloc(1024 * 1024);
  const fd = fs.openSync(abs, 'r');
  try {
    for (let n; (n = fs.readSync(fd, b, 0, b.length, null));) h.update(b.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

/** The files two copies must agree on, each by its sha256: documents, media, fonts, translations, chats and branch
 * records (not the version history or the media index's upload notes, which are each copy's own). */
export function synced(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const keep = /^(moga\.json|compositions\/|components\/|media\/|fonts\/|locales\/|chats\/|\.branches\/(records|objects)\/)/;
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (e.isDirectory()) walk(abs);
      else if (keep.test(rel) && !rel.endsWith('.partial')) out[rel] = sha256(abs);
    }
  };
  walk(dir);
  return out;
}

export const tick = () => new Promise((r) => setTimeout(r, 5));
export async function until(ok: () => boolean, what: string, ms = 120_000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await tick();
  }
}
