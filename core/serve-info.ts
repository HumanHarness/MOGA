// What the one `moga serve` of a MOGA home writes about itself (<home>/serve/serve.json) and says when it is asked
// (GET /api/serve), read alike by the CLI (ops/shared-serve.ts) and the desktop app (studio/features/engine.ts).
// Decision: docs/decisions/shared-serve.md#life.

/** The versions of the protocol between a program and the shared serve that this MOGA speaks. */
export const SERVE_PROTOCOLS = [1];

export type ServeInfo = {
  pid: number;
  /** when it started, ISO; with the pid it names one serve and no later one */
  started: string;
  /** where it listens: http://127.0.0.1:<port> */
  url: string;
  /** where a `moga mcp` connects: a socket file, on Windows a named pipe (mcp/channel.ts) */
  channel: string;
  version: string;
  protocols: number[];
  /** the MOGA it runs from, so a person with several copies can tell which one answers */
  from: string;
};

/** What `text` says of a serve, or null when it is not a serve's: a file of another kind, or an answer of whatever else
 * listens at the address. */
export function parseServe(text: string): ServeInfo | null {
  let v: Partial<ServeInfo> | null;
  try {
    v = JSON.parse(text) as Partial<ServeInfo> | null;
  } catch {
    return null;
  }
  const whole =
    Number.isInteger(v?.pid) &&
    typeof v!.started === 'string' &&
    typeof v!.version === 'string' &&
    typeof v!.channel === 'string' &&
    typeof v!.from === 'string' &&
    Array.isArray(v!.protocols) &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(v!.url ?? '');
  return whole ? (v as ServeInfo) : null;
}

/** Whether the serve that answered is the one the file is about, not another program that took its port since. */
export const sameServe = (a: ServeInfo, b: ServeInfo) => a.pid === b.pid && a.started === b.started;

const parts = (v: string) => v.split('-')[0]!.split('.').map(Number);

/** Whether version `a` is `b` or newer, by its numbers. */
export function atLeast(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return true;
}

/** Whether a program of `version` may use this serve: it speaks a protocol the program does, and is no older. */
export const serves = (s: ServeInfo, version: string) => atLeast(s.version, version) && speaks(s.protocols);
/** Whether this MOGA speaks one of `protocols`. */
export const speaks = (protocols: number[]) => protocols.some((p) => SERVE_PROTOCOLS.includes(p));
