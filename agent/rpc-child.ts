// A child process spoken to in JSON lines, one request and its answer by id (DP8): `codex app-server` and MOGA's own
// MCP server (`moga mcp`), each request an Effect (decision 0011). Every request ends: with its answer, with the reason the process ended (it exited, or never
// started), when it was stopped, or when no answer came in time. Before this each caller kept its own map of waiting
// requests, and a Codex that exited while nothing was waiting left its turn, or the model list, waiting for ever.
import type { ChildProcess } from 'node:child_process';
import readline from 'node:readline';
import { Effect } from 'effect';

/** How long a request may wait for its answer when it names no time of its own. A tool call names none: it runs as long
 * as the operation does, and the person's stop ends it. Tests shorten it. */
export const ANSWER = { ms: 120_000 };

type Waiting = { ok: (v: any) => void; fail: (e: Error) => void };
export type RpcChild = {
  /** Sends a request and waits for its answer. `ms: 0` waits as long as the process runs. */
  request(method: string, params: unknown, o?: { ms?: number; signal?: AbortSignal }): Promise<any>;
  /** Sends a message that has no answer: a notification, or the answer to the process's own request. */
  send(m: unknown): void;
  /** Settles once the process can answer nothing more, with why. */
  ended: Promise<Error>;
  close(): void;
};

/**
 * @param name  what the person reads in an error: "Codex", "MOGA's MCP server"
 * @param other a message that is not the answer to a request here: a notification, or the process asking something
 */
export function rpcChild(
  child: ChildProcess,
  name: string,
  o: { jsonrpc?: boolean; stderr?: () => string; other?: (m: Record<string, any>) => void } = {},
): RpcChild {
  let next = 1;
  const waiting = new Map<number, Waiting>();
  let gone: Error | undefined;
  let said: (e: Error) => void = () => {};
  const ended = new Promise<Error>((r) => (said = r));
  const end = (why: string) => {
    if (gone) return;
    const tail = o.stderr?.().trim();
    gone = new Error(tail ? `${why}: ${tail}` : why);
    for (const w of waiting.values()) w.fail(gone);
    waiting.clear();
    said(gone);
  };
  child.on('error', (e) => end(`${name} could not start: ${e.message}`));
  child.on('exit', (code, signal) => end(`${name} ended (${signal ?? `exit ${code}`})`));
  // written to after it ended: the exit says so
  child.stdin!.on('error', () => {});
  const send = (m: unknown) => {
    if (!gone) child.stdin!.write(JSON.stringify(o.jsonrpc ? { jsonrpc: '2.0', ...(m as object) } : m) + '\n');
  };
  readline.createInterface({ input: child.stdout! }).on('line', (line) => {
    let m: Record<string, any>;
    try {
      m = JSON.parse(line);
    } catch {
      return; // not a message
    }
    const w = m.id !== undefined && !m.method ? waiting.get(m.id) : undefined;
    if (!w) return o.other?.(m);
    waiting.delete(m.id);
    if (m.error) w.fail(new Error(`${name}: ${m.error.message ?? JSON.stringify(m.error)}`));
    else w.ok(m.result);
  });
  return {
    request(method, params, { ms = ANSWER.ms, signal } = {}) {
      if (signal?.aborted) return Promise.reject(new Error('stopped'));
      // the answer, the process ending, or (interrupted by the time or the stop) the request forgotten
      const answer = Effect.callback<any, Error>((resume) => {
        if (gone) return resume(Effect.fail(gone));
        const id = next++;
        waiting.set(id, { ok: (v) => resume(Effect.succeed(v)), fail: (e) => resume(Effect.fail(e)) });
        send({ id, method, params });
        return Effect.sync(() => waiting.delete(id));
      });
      const timed =
        ms > 0
          ? Effect.timeoutOrElse(answer, {
              duration: ms,
              orElse: () => Effect.fail(new Error(`${name} did not answer ${method} within ${Math.round(ms / 1000)} s`)),
            })
          : answer;
      return Effect.runPromise(timed, signal ? { signal } : undefined).catch((e) => {
        throw signal?.aborted ? new Error('stopped') : e;
      });
    },
    send,
    ended,
    close() {
      child.stdin!.end();
      child.kill('SIGTERM');
    },
  };
}
