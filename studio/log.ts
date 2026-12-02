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

/** Notes an error the Studio met (one MOGA already logged keeps the server's reference) and returns its reference. */
export function noteError(ev: string, err: unknown, data?: Record<string, unknown>): string {
  const e = (err instanceof Error ? err : new Error(String(err))) as RefError;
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
  return e.ref;
}

/** A message with its reference, for a line that shows an error: "composition not found (E-7F3A)". */
export const withRef = (err: unknown) => {
  const e = err as RefError;
  return e?.ref ? `${e.message} (${e.ref})` : (e?.message ?? String(err));
};

/** The Studio's entries so far, oldest first. */
export const clientLog = (): ClientEntry[] => kept.slice();
