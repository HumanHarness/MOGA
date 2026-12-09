// The Studio's own steps in the event log (FR11): every operation it calls, how the stage answered each load, and every
// error it shows. Kept in memory (the latest 1000) and sent with `export_logs`, which merges them with what MOGA's
// processes keep on disk. Entries have the same shape and names as core/log.ts ("part.step").
export type Level = 'debug' | 'info' | 'warn' | 'error';
export type ClientEntry = {
  t: string;
  lvl: Level;
  ev: string;
  src: 'studio';
  ms?: number;
  ok?: boolean;
  ref?: string;
  msg?: string;
  data?: Record<string, unknown>;
};

const SIZE = 1000;
const kept: ClientEntry[] = [];

export function note(lvl: Level, ev: string, fields: Omit<ClientEntry, 't' | 'lvl' | 'ev' | 'src'> = {}): ClientEntry {
  const e: ClientEntry = { t: new Date().toISOString(), lvl, ev, src: 'studio', ...fields };
  kept.push(e);
  if (kept.length > SIZE) kept.shift();
  return e;
}

/** An error a person can quote: its message and the reference that finds it in the log. */
export type RefError = Error & { ref?: string };

/** Where the Studio's own errors are reported (usage analytics, features/consent.tsx); MOGA reports its own. */
let report: ((e: RefError, ev: string) => void) | undefined;
export const onStudioError = (fn: typeof report) => void (report = fn);

/**
 * How many errors the Studio reports: the same step and kind once a minute, and at most REPORTS_PER_MINUTE in all. A
 * failure that repeats (a request in a loop, a frame that throws every tick) stays in the local log every time but
 * reaches analytics once, so no error, and no bug in how errors are reported, can turn into a flood of requests.
 */
export const REPORTS_PER_MINUTE = 10;
const reported = new Map<string, number>();
let windowStart = 0;
let inWindow = 0;
export function mayReport(ev: string, kind: string, now = Date.now()): boolean {
  if (now - windowStart >= 60_000) {
    windowStart = now;
    inWindow = 0;
    for (const [k, t] of reported) if (now - t >= 60_000) reported.delete(k);
  }
  const key = `${ev}\u0000${kind}`;
  const last = reported.get(key);
  if (last !== undefined && now - last < 60_000) return false;
  if (inWindow >= REPORTS_PER_MINUTE) return false;
  reported.set(key, now);
  inWindow++;
  return true;
}
/** For tests: forget what was reported. */
export const resetReports = () => (reported.clear(), (windowStart = 0), (inWindow = 0));

/** Notes an error the Studio met (one MOGA already logged keeps the server's reference) and returns its reference. */
export function noteError(ev: string, err: unknown, data?: Record<string, unknown>): string {
  const e = (err instanceof Error ? err : new Error(String(err))) as RefError;
  const fresh = !e.ref;
  if (!e.ref) {
    const b = new Uint8Array(2);
    crypto.getRandomValues(b);
    e.ref =
      'E-' +
      [...b]
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
  }
  note('error', ev, { ok: false, ref: e.ref, msg: e.message, ...(data ? { data } : {}) });
  // An error that reached MOGA was counted there. A failed analytics request is kept locally, but
  // reporting that failure through the same request would start another report every time it fails.
  if (fresh && ev !== 'studio.op.track' && mayReport(ev, e.name))
    try {
      report?.(e, ev);
    } catch {
      /* reporting never adds an error of its own */
    }
  return e.ref;
}

/** A message with its reference, for a line that shows an error: "composition not found (E-7F3A)". */
export const withRef = (err: unknown) => {
  const e = err as RefError;
  return e?.ref ? `${e.message} (${e.ref})` : (e?.message ?? String(err));
};

/** The Studio's entries so far, oldest first. */
export const clientLog = (): ClientEntry[] => kept.slice();
