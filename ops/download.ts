// Every download MOGA makes (FR1.2): a package from MOGA Hub (hub_import), one from a web address (import_package url),
// and whatever comes next the same way (media in packages). One module, so each of them shows how far it got, survives
// a dropped connection and can be stopped:
//   - progress: received / total bytes, to the caller (onProgress: the CLI's line, MCP's progress notifications) and to
//     every listener of `downloadEvents` (the Studio, over /api/events); `listDownloads` (the downloads operation) lists them.
//   - resume: the bytes land in <MOGA home>/downloads/<key>.part; a cut connection continues from there with a Range
//     request (If-Range on the server's validator), in this call or a later one. A server that answers the whole file
//     again (200) starts it over.
//   - retries: a network error, a stall (no byte for stallMs), 408/425/429 and 5xx are tried again with growing,
//     jittered waits (Retry-After when the server sends one); any other answer fails at once with the server's reason.
//   - integrity: the whole file is checked (size, sha256 and/or the caller's check, e.g. a package's own hashes) before
//     it is handed over; a damaged one is downloaded once more from the start, then fails.
//   - cancel: cancelDownload(id) or the caller's signal stops it and removes what it had.
//   - clean: a finished, failed-for-good or cancelled download leaves nothing behind; a part kept for resuming is
//     removed after a day.
// Nothing here touches a project: callers download in an operation's prepare, before the project's lock is taken, and
// only write the result under it.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { mogaAgent } from './user-agent.ts';

export type DownloadStatus = 'downloading' | 'retrying' | 'checking' | 'done' | 'failed' | 'cancelled';
export type Download = {
  id: string;
  url: string;
  /** what is downloaded, for a person: a package's name */
  label: string;
  /** the project it is for (its folder), so a window shows only its own */
  project?: string;
  status: DownloadStatus;
  received: number;
  /** null until the server says */
  total: number | null;
  /** 1 for the first try */
  attempt: number;
  /** bytes a second, over the last few seconds */
  rate: number;
  /** received when this call started: more than 0 when it continued an earlier one */
  resumedFrom: number;
  error?: string;
  started: string;
};

export type DownloadOptions = {
  label?: string;
  project?: string;
  headers?: Record<string, string>;
  /** the file is refused when the server says, or it turns out, it is larger */
  maxBytes?: number;
  /** the exact size it must have */
  size?: number;
  /** the sha256 of the whole file: hex, or "sha256-<hex>" */
  sha256?: string;
  /** throws when the bytes are not what was asked for (a package's own hashes) */
  check?: (bytes: Uint8Array) => void;
  /** only this stretch of the file at url (a file inside a .moga on the web): asked for with Range, so a server that
   * cannot send part of a file fails it */
  range?: { start: number; length: number };
  /** where the part is kept between tries: the same key continues the same file (default: from the url) */
  key?: string;
  signal?: AbortSignal;
  onProgress?: (d: Download) => void;
};

/** The waits and limits; tests make them short. */
export const tuning = { retries: 5, backoffMs: 500, maxBackoffMs: 8000, stallMs: 30_000, progressMs: 100, keepPartMs: 24 * 3600_000 };

export const downloadEvents = new EventEmitter();
downloadEvents.setMaxListeners(0);

type Live = Download & { abort: AbortController; done: Promise<Uint8Array> };
const live = new Map<string, Live>();
/** the last few that ended, so a list still shows how they ended */
const ended: Download[] = [];
const byKey = new Map<string, Live>();

const pub = (d: Live | Download): Download => {
  const { abort: _a, done: _d, ...rest } = d as Live;
  return { ...rest };
};
const emit = (d: Live, o: DownloadOptions) => {
  const v = pub(d);
  o.onProgress?.(v);
  downloadEvents.emit('download', v);
};

/** Downloads in progress, then the last ones that ended; with project, only that project's. */
export function listDownloads(project?: string): Download[] {
  const all = [...[...live.values()].map(pub), ...ended];
  return project ? all.filter((d) => !d.project || d.project === project) : all;
}

/** A download made of many (a whole project's files, a package and its media's pieces): one entry for all of them,
 * listed and told as one, so a person sees how far the whole has got. Its signal is aborted when it is cancelled
 * (cancelDownload); pass it to each part. total may be null until it is known (total()). */
export function downloadGroup(
  url: string,
  label: string,
  total: number | null,
  o: { project?: string; signal?: AbortSignal; onProgress?: (d: Download) => void } = {},
) {
  const abort = new AbortController();
  if (o.signal?.aborted) abort.abort(o.signal.reason);
  else o.signal?.addEventListener('abort', () => abort.abort(o.signal!.reason ?? new CancelledError()), { once: true });
  const d = {
    id: `d-${crypto.randomBytes(4).toString('hex')}`,
    url,
    label,
    ...(o.project ? { project: o.project } : {}),
    status: 'downloading',
    received: 0,
    total,
    attempt: 1,
    rate: 0,
    resumedFrom: 0,
    started: new Date().toISOString(),
    abort,
    done: Promise.resolve(new Uint8Array()),
  } as Live;
  live.set(d.id, d);
  const t0 = Date.now();
  let last = 0;
  const opts = { onProgress: o.onProgress };
  emit(d, opts);
  return {
    id: d.id,
    signal: abort.signal,
    /** n more bytes are in */
    add(n: number) {
      d.received += n;
      const now = Date.now();
      d.rate = now > t0 ? Math.round((d.received * 1000) / (now - t0)) : 0;
      if (now - last >= tuning.progressMs || (d.total !== null && d.received >= d.total)) {
        last = now;
        emit(d, opts);
      }
    },
    /** how many bytes all of it comes to, once known (never fewer than are already in) */
    total(n: number) {
      const t = Math.max(n, d.received);
      if (t === d.total) return;
      d.total = t;
      emit(d, opts);
    },
    /** it ended: done, or failed (cancelled when its signal was aborted) */
    end(e?: unknown) {
      d.status = !e ? 'done' : abort.signal.aborted ? 'cancelled' : 'failed';
      if (e) d.error = (e as Error).message;
      live.delete(d.id);
      ended.unshift(pub(d));
      ended.length = Math.min(ended.length, 10);
      emit(d, opts);
    },
  };
}

/** Stops a download: it fails with "cancelled" and what it had is removed. */
export function cancelDownload(id: string): Download {
  const d = live.get(id);
  if (!d) {
    const e = ended.find((x) => x.id === id);
    if (e) return e;
    throw new Error(`no download ${id} (downloads lists them)`);
  }
  d.abort.abort(new CancelledError());
  return pub(d);
}

class CancelledError extends Error {
  constructor() {
    super('the download was cancelled');
  }
}
/** A failure worth trying again (the network, a stall, a busy server). */
class Transient extends Error {
  wait?: number;
  constructor(message: string, wait?: number) {
    super(message);
    this.wait = wait;
  }
}

const dir = () => path.join(home(), 'downloads');
const partOf = (key: string) => path.join(dir(), `${key}.part`);
const metaOf = (key: string) => path.join(dir(), `${key}.json`);
type Meta = { url: string; validator?: string; total?: number | null };

function readMeta(key: string): Meta | null {
  try {
    return JSON.parse(fs.readFileSync(metaOf(key), 'utf8')) as Meta;
  } catch {
    return null;
  }
}
function drop(key: string) {
  fs.rmSync(partOf(key), { force: true });
  fs.rmSync(metaOf(key), { force: true });
}
const sizeOf = (f: string) => {
  try {
    return fs.statSync(f).size;
  } catch {
    return 0;
  }
};

/** Removes parts nobody came back for. */
function sweep() {
  let names: string[];
  try {
    names = fs.readdirSync(dir());
  } catch {
    return;
  }
  const now = Date.now();
  for (const n of names) {
    const key = n.replace(/\.(part|json)$/, '');
    if (byKey.has(key)) continue;
    try {
      if (now - fs.statSync(path.join(dir(), n)).mtimeMs > tuning.keepPartMs) fs.rmSync(path.join(dir(), n), { force: true });
    } catch {
      /* gone already */
    }
  }
}

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal.removeEventListener('abort', on);
      resolve();
    }, ms);
    const on = () => {
      clearTimeout(t);
      reject(signal.reason);
    };
    signal.addEventListener('abort', on, { once: true });
  });
const retryAfter = (h: string | null): number | undefined => {
  if (!h) return undefined;
  const s = Number(h);
  if (Number.isFinite(s)) return Math.min(30_000, s * 1000);
  const t = Date.parse(h);
  return Number.isFinite(t) ? Math.min(30_000, Math.max(0, t - Date.now())) : undefined;
};
const hexOf = (h: string) => h.replace(/^sha256-/, '').toLowerCase();
const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

/** Downloads url whole and checked (see the top of this file). Two calls for the same key share one download. */
export function download(url: string, o: DownloadOptions = {}): Promise<Uint8Array> {
  const key = o.key ?? crypto.createHash('sha256').update(url).digest('hex').slice(0, 32);
  const same = byKey.get(key);
  if (same) {
    // the same file asked for twice (two windows, an agent and a person): one download, both get it
    const relay = (d: Download) => d.id === same.id && o.onProgress?.(d);
    downloadEvents.on('download', relay);
    return same.done.finally(() => downloadEvents.off('download', relay));
  }
  const abort = new AbortController();
  const onOuter = () => abort.abort(o.signal!.reason ?? new CancelledError());
  if (o.signal?.aborted) onOuter();
  else o.signal?.addEventListener('abort', onOuter, { once: true });
  const d = {
    id: `d-${crypto.randomBytes(4).toString('hex')}`,
    url,
    label: o.label ?? url.split('/').pop() ?? url,
    ...(o.project ? { project: o.project } : {}),
    status: 'downloading',
    received: 0,
    total: null,
    attempt: 1,
    rate: 0,
    resumedFrom: 0,
    started: new Date().toISOString(),
    abort,
  } as unknown as Live;
  d.done = run(d, key, o).finally(() => {
    o.signal?.removeEventListener('abort', onOuter);
    live.delete(d.id);
    byKey.delete(key);
    ended.unshift(pub(d));
    ended.length = Math.min(ended.length, 10);
  });
  live.set(d.id, d);
  byKey.set(key, d);
  // told at once, as downloadGroup does: the caller (and a list) has its id before the server answers, so it can be
  // cancelled while it is still connecting
  emit(d, o);
  return d.done;
}

async function run(d: Live, key: string, o: DownloadOptions): Promise<Uint8Array> {
  fs.mkdirSync(dir(), { recursive: true });
  sweep();
  const signal = d.abort.signal;
  const meta = readMeta(key);
  // a part from an earlier call continues only when it is the same file: same address, and something proves the bytes
  // on the server did not change (its validator, or the check made at the end)
  const canResume = (m: Meta | null) => !!m && m.url === d.url && (!!m.validator || !!o.sha256 || !!o.check);
  if (!canResume(meta)) drop(key);
  let validator = meta?.validator;
  d.received = d.resumedFrom = sizeOf(partOf(key));
  d.total = o.range?.length ?? meta?.total ?? o.size ?? null;
  let fresh = false; // downloaded once more from the start after a failed check
  const pieced = { yes: d.resumedFrom > 0 }; // joined from more than one request
  let failures = 0;
  try {
    for (;;) {
      try {
        await once(d, key, o, validator, (v) => (validator = v), pieced);
      } catch (e) {
        if (signal.aborted) throw signal.reason;
        if (!(e instanceof Transient) || failures >= tuning.retries) throw e;
        failures++;
        d.attempt++;
        d.status = 'retrying';
        d.error = e.message;
        d.rate = 0;
        emit(d, o);
        const wait = e.wait ?? Math.min(tuning.maxBackoffMs, tuning.backoffMs * 2 ** (failures - 1)) * (0.5 + Math.random() / 2);
        await sleep(wait, signal);
        continue;
      }
      d.status = 'checking';
      delete d.error;
      emit(d, o);
      const bytes = new Uint8Array(fs.readFileSync(partOf(key)));
      try {
        if (o.size !== undefined && bytes.length !== o.size) throw new Error(`expected ${o.size} bytes, got ${bytes.length}`);
        if (o.sha256 && crypto.createHash('sha256').update(bytes).digest('hex') !== hexOf(o.sha256)) throw new Error('its sha256 does not match');
        o.check?.(bytes);
      } catch (e) {
        drop(key);
        if (fresh) throw new Error(`the download is damaged: ${(e as Error).message}`);
        // in one piece, the file is what the server has: no use asking again
        if (!pieced.yes) throw e;
        // a part kept from before may have been the bad one: once more, from nothing
        fresh = true;
        pieced.yes = false;
        validator = undefined;
        d.received = d.resumedFrom = 0;
        d.attempt++;
        d.status = 'retrying';
        d.error = (e as Error).message;
        emit(d, o);
        continue;
      }
      drop(key);
      d.status = 'done';
      d.total = bytes.length;
      emit(d, o);
      return bytes;
    }
  } catch (e) {
    const cancelled = signal.aborted;
    d.status = cancelled ? 'cancelled' : 'failed';
    d.error = (e as Error).message;
    // a connection that failed every try keeps its part, so asking again continues it; anything else starts over
    const keep = !cancelled && e instanceof Transient && sizeOf(partOf(key)) > 0;
    if (!keep) drop(key);
    emit(d, o);
    if (cancelled) throw e instanceof Error ? e : new CancelledError();
    throw new Error(
      e instanceof Transient
        ? `could not download ${d.label} after ${d.attempt} tries: ${e.message}${keep ? ` (${mb(d.received)} kept: trying again continues from there)` : ''}`
        : (e as Error).message,
    );
  }
}

/** One request: continues the part from where it ends, appending what arrives. Throws Transient for what a retry may
 * fix. */
async function once(
  d: Live,
  key: string,
  o: DownloadOptions,
  validator: string | undefined,
  setValidator: (v: string | undefined) => void,
  pieced: { yes: boolean },
) {
  const part = partOf(key);
  let offset = sizeOf(part);
  if (d.total !== null && offset > d.total) {
    drop(key);
    offset = 0;
  }
  if (d.total !== null && offset === d.total && offset > 0) return; // all here already
  const stall = new AbortController();
  const signal = AbortSignal.any([d.abort.signal, stall.signal]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stall.abort(new Transient(`no data for ${Math.round(tuning.stallMs / 1000)} s`)), tuning.stallMs);
  };
  const headers: Record<string, string> = { ...mogaAgent(), ...o.headers };
  if (o.range) headers.range = `bytes=${o.range.start + offset}-${o.range.start + o.range.length - 1}`;
  else if (offset > 0) {
    headers.range = `bytes=${offset}-`;
    if (validator) headers['if-range'] = validator;
  }
  arm();
  let res: Response;
  try {
    res = await fetch(d.url, { headers, signal });
  } catch (e) {
    clearTimeout(timer);
    if (d.abort.signal.aborted) throw d.abort.signal.reason;
    throw stall.signal.aborted ? stall.signal.reason : new Transient(`the connection failed (offline?): ${(e as Error).message}`);
  }
  try {
    if (res.status === 416 && offset > 0) {
      // the part is longer than the file now: start over
      drop(key);
      throw new Transient('the file changed on the server', 0);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let reason: string | undefined;
      try {
        reason = (JSON.parse(text) as { error?: string }).error;
      } catch {
        /* not JSON */
      }
      const message = reason ?? `the server answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
      if (RETRY_STATUS.has(res.status)) throw new Transient(message, retryAfter(res.headers.get('retry-after')));
      throw new Error(message);
    }
    const v = res.headers.get('etag') ?? res.headers.get('last-modified') ?? undefined;
    if (o.range) {
      if (res.status !== 206) throw new Error(`the server cannot send part of ${d.label}'s file`);
      // a page on another site may not read Content-Range (it is not exposed): only a wrong one is refused
      const m = /^bytes (\d+)-/.exec(res.headers.get('content-range') ?? '');
      if (m && Number(m[1]) !== o.range.start + offset) {
        drop(key);
        throw new Transient('the server sent another part than asked for', 0);
      }
      d.total = o.range.length;
      pieced.yes ||= offset > 0;
    } else if (res.status === 206) {
      const m = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers.get('content-range') ?? '');
      if (!m || Number(m[1]) !== offset) {
        drop(key);
        throw new Transient('the server sent another part than asked for', 0);
      }
      if (m[2] !== '*') d.total = Number(m[2]);
      pieced.yes = true;
    } else {
      // the whole file (a server without ranges, or one whose file changed): from the start
      if (offset > 0) fs.rmSync(part, { force: true });
      offset = 0;
      const len = res.headers.get('content-length');
      d.total = len !== null && res.headers.get('content-encoding') === null ? Number(len) : (o.size ?? null);
    }
    if (o.size !== undefined && d.total !== null && d.total !== o.size) throw new Error(`the server has ${d.total} bytes, not the ${o.size} expected`);
    if (o.maxBytes && d.total !== null && d.total > o.maxBytes) throw new Error(`${d.label} is too large (${mb(d.total)}; at most ${mb(o.maxBytes)})`);
    if (v !== validator) setValidator(v);
    fs.writeFileSync(metaOf(key), JSON.stringify({ url: d.url, validator: v, total: d.total } satisfies Meta));
    d.received = offset;
    d.status = 'downloading';
    emit(d, o);
    if (!res.body) throw new Transient('the server sent no body');
    const fd = fs.openSync(part, offset > 0 ? 'a' : 'w');
    const reader = res.body.getReader();
    let last = Date.now();
    const window: [number, number][] = [[last, offset]];
    try {
      for (;;) {
        let r: ReadableStreamReadResult<Uint8Array>;
        try {
          r = await reader.read();
        } catch (e) {
          if (d.abort.signal.aborted) throw d.abort.signal.reason;
          throw stall.signal.aborted ? stall.signal.reason : new Transient(`the connection dropped: ${(e as Error).message}`);
        }
        if (r.done) break;
        arm();
        fs.writeSync(fd, r.value);
        d.received += r.value.length;
        if (o.maxBytes && d.received > o.maxBytes) throw new Error(`${d.label} is too large (more than ${mb(o.maxBytes)})`);
        const now = Date.now();
        if (now - last >= tuning.progressMs) {
          window.push([now, d.received]);
          while (window.length > 2 && now - window[0][0] > 3000) window.shift();
          const [t0, b0] = window[0];
          d.rate = now > t0 ? Math.round(((d.received - b0) * 1000) / (now - t0)) : 0;
          last = now;
          emit(d, o);
        }
      }
    } finally {
      fs.closeSync(fd);
      void reader.cancel().catch(() => {});
    }
    if (d.total !== null && d.received < d.total) throw new Transient(`the connection closed at ${mb(d.received)} of ${mb(d.total)}`, 0);
    if (d.total === null) d.total = d.received;
    emit(d, o);
  } finally {
    clearTimeout(timer);
  }
}

/** What an operation's caller wants to hear of a download (context.ts progress, signal), as download options. */
export function reportTo(ctx: { progress?: (p: { done: number; total: number | null; message: string }) => void; signal?: AbortSignal }) {
  return {
    ...(ctx.progress
      ? {
          onProgress: (d: Download) =>
            ctx.progress!({
              done: d.received,
              total: d.total,
              message:
                d.status === 'retrying'
                  ? `${d.label}: ${d.error ?? 'connection lost'}, try ${d.attempt}`
                  : d.status === 'checking'
                    ? `${d.label}: checking`
                    : `${d.label}: ${mb(d.received)}${d.total ? ` of ${mb(d.total)}` : ''}`,
            }),
        }
      : {}),
    ...(ctx.signal ? { signal: ctx.signal } : {}),
  };
}
