// What the one `moga serve` of a MOGA home writes about itself (<home>/serve/serve.json) and says when it is asked
// (GET /api/serve), read alike by the CLI (ops/shared-serve.ts) and the desktop app (studio/features/engine.ts).
// Decision: docs/decisions/shared-serve.md#life.

/** The versions of the protocol between a program and the shared serve that this MOGA speaks. */
export const SERVE_PROTOCOLS = [1];

/** What Node is given to be a serve that a program starts, from MOGA's file `js`. V8's young generation is at half its
 * default limit: it grows to three times the limit in a burst of work (a project opening) and keeps that, nearly empty,
 * until V8 collects at idle, 10 to 30 s later. A serve lives all day and leaves the heavy work to other processes: with
 * half it holds less after such a burst and opens and renders in the same time; with a quarter it opens more slowly
 * (measured in #2526). */
export const serveArgs = (js: string) => ['--max-semi-space-size=8', js, 'serve', '--leave-when-idle'];
/** How long a serve that lives is waited for before a person is told that it does not answer. */
export const SERVE_ANSWER_MS = 60_000;
/** How long one question to a serve may go unanswered; one that is well answers in milliseconds. */
export const SERVE_ASK_MS = 5000;

/** The key at the front of a path of the serve's. */
export const SERVE_KEY = /^\/k\/([0-9a-f]{32})(?=[/?]|$)/;
/** An address of the serve's as it may be written down: without its key. */
export const withoutKey = (url: string) => url.replace(/\/k\/[0-9a-f]{32}/, '');

/** Whether a MOGA's address, with or without its key, is on this computer. */
export const onThisComputer = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/k\/[0-9a-f]{32})?$/.test(url);

export type ServeInfo = {
  pid: number;
  /** when it started, ISO; with the pid it names one serve and no later one */
  started: string;
  /** where it listens, its key in front of every path: http://127.0.0.1:<port>/k/<key> (server/serve-key.ts) */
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
    /^http:\/\/127\.0\.0\.1:\d+\/k\/[0-9a-f]{32}$/.test(v!.url ?? '');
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
