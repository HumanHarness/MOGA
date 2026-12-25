// What `moga mcp` (forward.ts) and the serve (door.ts) say to each other over the channel in the MOGA home: a socket file
// only the user can open, a named pipe on Windows (docs/decisions/shared-serve.md#door). One JSON message a line. The
// agent's MCP messages pass as they are; the two's own have the one key `moga`. The forwarder speaks first.
import type { Socket } from 'node:net';

/** A forwarder's first line. */
export type Hello = {
  /** the versions of the protocol it speaks (core/serve-info.ts) */
  protocols: number[];
  version: string;
  /** the agent's connection, the same after a loss: what it changes is one batch to review */
  session: string;
  /** where it was started: the project there is the one a session starts on when none is named */
  cwd: string;
  /** the project it works on, by its folder: `--project`, and after a loss the one it was on */
  project?: string;
  /** the conversation turn it works for (--by <chat>:<message>) */
  by?: { chat: string; message: string };
  /** its turn is linted once at its end, so an edit answers without (--lint end) */
  lintAtEnd?: boolean;
  /** every operation as a tool of its own (MOGA_MCP_TOOLS=all) */
  allTools?: boolean;
};

export type FromForwarder =
  | { hello: Hello }
  /** the answer to this request has reached the agent's side */
  | { got: string | number }
  /** the agent is gone: what it still waits for is stopped */
  | { bye: true };

export type FromServe =
  /** `known`: the session goes on where it was. The project it is on, by its folder. */
  | { welcome: { known: boolean; project: string | null } }
  /** no session: why, for the agent to read */
  | { refused: string }
  /** the serve is handing over: come back to the next one. How many jobs it finishes first */
  | { later: number }
  /** this request was not begun, as the serve is handing over: it is for the next one */
  | { not: string | number }
  /** the session works on another project now */
  | { project: string | null };

/** On a request sent again to a serve that is not the one it was sent to first: that it may have been made already, and
 * the project it is for, which the session may have left since (`_meta`). */
export const AGAIN = 'moga/again';
export type Again = { project: string | null };

export type Message = {
  jsonrpc: '2.0';
  id?: string | number;
  method?: string;
  params?: { _meta?: Record<string, unknown> };
  result?: unknown;
  error?: unknown;
};

export const say = (to: { write(text: string): unknown }, m: Message | { moga: FromForwarder | FromServe }) => void to.write(JSON.stringify(m) + '\n');

/** Calls `each` with every whole line that comes, parsed. A line that is not JSON ends the connection it came on. */
export function hear(from: Pick<Socket, 'on' | 'setEncoding' | 'destroy'>, each: (m: Message, own?: unknown) => void) {
  let rest = '';
  from.setEncoding('utf8');
  from.on('data', (d: string) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line.trim()) continue;
      let m;
      try {
        m = JSON.parse(line);
      } catch (e) {
        return void from.destroy(e as Error);
      }
      each(m, m?.moga);
    }
  });
}
