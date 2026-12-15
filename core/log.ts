// The event log (FR11): what happened, step by step, so a person who hits a problem can hand over exactly what led to
// it. Each entry is one step: an operation, an agent's turn or tool call, an error. Entries carry the call and turn they
// belong to (kept across awaits where the platform can), so an agent's step lines up with every operation it caused.
// Every process keeps its latest entries in a ring; a sink (ops/log-store.ts in Node) keeps them longer.
//
// Names are "part.step", the same scheme as the diagnosis spans (runtime/diag.ts): op.<operation>, agent.turn,
// agent.tool, agent.ask, http.error. An error gets a short reference (E-7F3A) that the person sees beside the message,
// and that finds it in the log.

export type Level = 'debug' | 'info' | 'warn' | 'error';
/** What an entry belongs to: the operation call, the conversation turn, the surface it came through. */
export type Scope = { call?: string; parent?: string; chat?: string; turn?: string; surface?: string; client?: string };
export type Entry = Scope & {
  /** ISO time */
  t: string;
  lvl: Level;
  /** "part.step" */
  ev: string;
  /** The process that wrote it: server, cli, mcp, web, studio, stage. */
  src?: string;
  ms?: number;
  ok?: boolean;
  /** An error's reference, shown to the person. */
  ref?: string;
  msg?: string;
  data?: Record<string, unknown>;
};

const RANK: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const SIZE = 2000;
const ring: Entry[] = [];
let head = 0;
const sinks = new Set<(e: Entry) => void>();
let source: string | undefined;

/** Names the process the entries come from. */
export function setSource(src: string) {
  source = src;
}

/** Sends every entry of `min` level and above to `fn` as well (a file, the Studio). Returns a function that stops it. */
export function addSink(fn: (e: Entry) => void, min: Level = 'info') {
  const f = (e: Entry) => RANK[e.lvl] >= RANK[min] && fn(e);
  sinks.add(f);
  return () => void sinks.delete(f);
}

// the scope follows awaits where the platform can carry it (Node's AsyncLocalStorage); elsewhere it is set by hand
type Store = { getStore(): Scope | undefined; run<T>(s: Scope, fn: () => T): T };
const als: Store | undefined = (() => {
  const p = (globalThis as { process?: { getBuiltinModule?(m: string): any } }).process;
  const m = p?.getBuiltinModule?.('node:async_hooks');
  return m?.AsyncLocalStorage ? new m.AsyncLocalStorage() : undefined;
})();

/** The scope entries are written in now. */
export const scope = (): Scope => als?.getStore() ?? {};

/** Runs fn with `s` added to the scope, so every entry written inside it (and in what it awaits) carries it. */
export function withScope<T>(s: Scope, fn: () => T): T {
  return als ? als.run({ ...scope(), ...s }, fn) : fn();
}

const hex = (n: number) => {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};
/** A short id for a call or turn in the log. */
export const newCallId = () => 'c' + hex(4);
/** A short reference a person can read out or paste: E-7F3A. */
export const newRef = () => 'E-' + hex(2).toUpperCase();

const SECRET = /(key|token|secret|password|passwd|toolSource|authorization|cookie|credential)/i;
const MAX = 160;
/** Makes a value safe and small for the log: secrets by name are hidden, long text is cut, deep values are summarised. */
export function redact(v: unknown, depth = 0): unknown {
  // a copy of the excerpt, not a slice: V8 keeps a slice's whole string alive (an imported file's base64, megabytes)
  if (typeof v === 'string') return v.length > MAX ? Array.from(v.slice(0, MAX)).join('') + `… (${v.length} chars)` : v;
  if (v === null || typeof v !== 'object') return v;
  if (depth >= 3) return Array.isArray(v) ? `[${v.length} items]` : '{…}';
  if (Array.isArray(v))
    return v.length > 20 ? [...v.slice(0, 20).map((x) => redact(x, depth + 1)), `… (${v.length} items)`] : v.map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v))
    out[k] = SECRET.test(k) && x != null && x !== '' ? '[redacted]' : k === 'stack' && typeof x === 'string' ? x.slice(0, 1200) : redact(x, depth + 1);
  return out;
}

/** Writes one entry. Returns it. */
export function log(lvl: Level, ev: string, fields: Partial<Omit<Entry, 't' | 'lvl' | 'ev'>> = {}): Entry {
  const { data, ...rest } = fields;
  const e: Entry = {
    t: new Date().toISOString(),
    lvl,
    ev,
    ...(source ? { src: source } : {}),
    ...scope(),
    ...rest,
    ...(data ? { data: redact(data) as Record<string, unknown> } : {}),
  };
  if (ring.length < SIZE) ring.push(e);
  else ring[head] = e;
  head = (head + 1) % SIZE;
  for (const s of sinks)
    try {
      s(e);
    } catch {
      /* a sink that fails must not break what it logs */
    }
  return e;
}

/** An error to show a person: its message and the reference that finds it in the log. */
export type LoggedError = Error & { ref?: string };

/** Logs an error once (an error already logged keeps its reference) and returns its reference. */
export function logError(ev: string, err: unknown, fields: Partial<Omit<Entry, 't' | 'lvl' | 'ev' | 'ref' | 'msg'>> = {}): string {
  const e = (err instanceof Error ? err : new Error(String(err))) as LoggedError;
  if (e.ref) return e.ref;
  const ref = newRef();
  log('error', ev, {
    ...fields,
    ok: false,
    ref,
    msg: e.message,
    data: { ...fields.data, kind: e.name, ...(e.stack ? { stack: e.stack.split('\n').slice(1, 6).join('\n') } : {}) },
  });
  try {
    e.ref = ref;
  } catch {
    /* a frozen error keeps no reference: it is logged again next time */
  }
  return ref;
}

/** Runs fn as the step `ev`: on success an entry with how long it took, on failure an error entry with a reference. */
export async function step<T>(ev: string, fn: () => Promise<T> | T, fields: Partial<Omit<Entry, 't' | 'lvl' | 'ev'>> & { lvl?: Level } = {}): Promise<T> {
  const t0 = performance.now();
  const { lvl = 'info', ...rest } = fields;
  try {
    const r = await fn();
    log(lvl, ev, { ...rest, ok: true, ms: Math.round(performance.now() - t0) });
    return r;
  } catch (e) {
    logError(ev, e, { ...rest, ms: Math.round(performance.now() - t0) });
    throw e;
  }
}

/** The entries kept in this process, oldest first. */
export function recent(): Entry[] {
  return ring.length < SIZE ? ring.slice() : [...ring.slice(head), ...ring.slice(0, head)];
}

/** Picks entries: from a level up, since a time, and (with ref) the ones of the same call or turn as that error. */
export function select(entries: Entry[], { level, since, ref }: { level?: Level; since?: string; ref?: string } = {}): Entry[] {
  let out = entries;
  if (since) out = out.filter((e) => e.t >= since);
  if (ref) {
    const hit = out.find((e) => e.ref === ref.toUpperCase());
    if (!hit) return [];
    const same = (e: Entry) => (hit.turn && e.turn === hit.turn) || (hit.call && (e.call === hit.call || e.parent === hit.call)) || e === hit;
    out = out.filter(same);
  }
  if (level) out = out.filter((e) => RANK[e.lvl] >= RANK[level]);
  return out;
}

/** Only for tests: forgets every entry. */
export function clearLog() {
  ring.length = 0;
  head = 0;
}
