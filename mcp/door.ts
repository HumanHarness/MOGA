// The serve's end of the channel (channel.ts): a session for each agent whose `moga mcp` connects, with its own MCP
// server and its own project (docs/decisions/shared-serve.md#sessions). A session outlives its connection for a while: a
// forwarder that comes back finds its answers here and nothing is begun twice. After the serve itself was lost, what a
// call made is known from the history (mcp/server.ts).
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import { turnRuns } from '../agent/working.ts';
import { logError } from '../core/log.ts';
import { speaks } from '../core/serve-info.ts';
import type { Context } from '../ops/context.ts';
import { home } from '../ops/home.ts';
import { findProject } from '../ops/project.ts';
import { listProjects } from '../ops/projects.ts';
import { hear, say, type FromForwarder, type FromServe, type Hello, type Message } from './channel.ts';
import { createMcpServer } from './server.ts';

/** How long a session waits for its forwarder to come back. */
const BACK_MS = 60_000;

/** Where this serve's forwarders connect. On Windows only the user may write to a pipe of theirs, and the serve says
 * nothing to whoever has written nothing. */
const place = () => (process.platform === 'win32' ? `\\\\.\\pipe\\moga-${randomBytes(16).toString('hex')}` : path.join(home(), 'serve', 'agents.sock'));

type Session = {
  /** what it was asked and its forwarder has not got the answer to: null while it is made */
  asked: Map<string | number, Message | null>;
  /** takes over the connection, and answers what hears it */
  attach(socket: net.Socket): (m: Message, own?: unknown) => void;
  /** ends the connection once nothing begun is unanswered, unless its turn still runs */
  leave(): void;
  /** the project it is on, by its folder */
  project(): string | null;
  close(): void;
};

export type Door = {
  channel: string;
  /** agents connected, or about to come back */
  sessions(): number;
  /** requests begun and not answered */
  calls(): number;
  /** begins nothing more: what is begun is answered, and each agent goes to the next serve. A turn of MOGA's own that
   * runs here goes on to its end, since the next serve only comes after it. `jobs`: how many it still finishes */
  drain(jobs: () => number): void;
  close(): void;
};

/** Lets agents in. `contextOf`: a project as this serve has it open, by its folder. */
export async function openDoor(contextOf: (dir: string) => Context, pace = { back: BACK_MS }): Promise<Door> {
  const sessions = new Map<string, Session>();
  const sockets = new Set<net.Socket>();
  let draining: (() => number) | null = null;
  const leaves = (hello: Hello) => !!draining && !(hello.by && turnRuns(hello.by.chat));

  const begin = (hello: Hello): Session => {
    let socket: net.Socket | null = null;
    let gone: NodeJS.Timeout | undefined;
    const asked: Session['asked'] = new Map();
    const transport: Transport = {
      start: async () => {},
      close: async () => transport.onclose?.(),
      send: async (message) => {
        const m = message as Message;
        if (m.id !== undefined && m.method === undefined) {
          // its forwarder has gone on without it (a request cancelled)
          if (!asked.has(m.id)) return;
          asked.set(m.id, m);
        }
        if (socket) say(socket, m);
        leave();
      },
    };
    const tell = (m: FromServe) => socket && say(socket, { moga: m });
    const leave = () => void (!leaves(hello) || [...asked.values()].includes(null) || socket?.end());
    const dir = hello.project ? path.resolve(hello.cwd, hello.project) : (findProject(hello.cwd) ?? listProjects().find((p) => !p.missing)?.dir);
    const { server, current } = createMcpServer(dir ? contextOf(dir) : null, {
      ...(hello.by ? { by: hello.by } : {}),
      ...(hello.lintAtEnd ? { lintAtEnd: true } : {}),
      ...(hello.allTools ? { allTools: true } : {}),
      session: hello.session,
      contextOf,
      moved: (to) => tell({ project: to }),
    });
    const close = () => {
      clearTimeout(gone);
      sessions.delete(hello.session);
      socket?.destroy();
      // what it still runs is stopped
      void server.close();
    };
    const own = (m: FromForwarder) => {
      if ('got' in m) asked.delete(m.got);
      else if ('bye' in m) close();
    };
    void server.connect(transport);
    return {
      asked,
      project: () => current()?.project.dir ?? null,
      close,
      leave,
      attach(next) {
        clearTimeout(gone);
        socket?.destroy();
        socket = next;
        next.on('close', () => {
          if (socket !== next) return;
          socket = null;
          gone = setTimeout(close, pace.back).unref();
        });
        return (m, mine) => {
          if (mine) return own(mine as FromForwarder);
          if (m.id !== undefined && m.method !== undefined) {
            if (asked.has(m.id)) {
              const answer = asked.get(m.id);
              if (answer) say(next, answer);
              return;
            }
            if (leaves(hello)) return tell({ not: m.id });
            asked.set(m.id, null);
          }
          if (m.method === 'notifications/cancelled') asked.delete((m.params as { requestId?: string | number }).requestId!);
          transport.onmessage?.(m as JSONRPCMessage);
        };
      },
    };
  };

  const listener = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {}); // its close follows
    let on = (_m: Message, own?: unknown): void => {
      const refuse = (m: FromServe) => {
        say(socket, { moga: m });
        socket.end();
      };
      const hello = (own as { hello?: Hello } | undefined)?.hello;
      if (!hello) return void socket.destroy();
      if (leaves(hello)) return refuse({ later: draining!() });
      if (!speaks(hello.protocols)) return refuse({ refused: `this MOGA is ${hello.version} and the one running is another that does not speak its protocol` });
      try {
        const known = sessions.get(hello.session);
        const session = known ?? begin(hello);
        sessions.set(hello.session, session);
        say(socket, { moga: { welcome: { known: !!known, project: session.project() } } });
        on = session.attach(socket);
      } catch (e) {
        refuse({ refused: `${(e as Error).message} [${logError('mcp.hello', e)}]` });
      }
    };
    hear(socket, (m, own) => on(m, own));
  });

  const channel = place();
  if (process.platform !== 'win32') {
    const folder = path.dirname(channel);
    fs.mkdirSync(folder, { recursive: true });
    // before anything listens there, so no other user ever reaches it
    fs.chmodSync(folder, 0o700);
    // left by a serve that was killed: this one holds the home's lock
    fs.rmSync(channel, { force: true });
  }
  await new Promise<void>((ok, fail) => listener.once('error', fail).listen(channel, ok));
  return {
    channel,
    sessions: () => sessions.size,
    calls: () => [...sessions.values()].reduce((n, s) => n + [...s.asked.values()].filter((a) => a === null).length, 0),
    drain(jobs) {
      draining = jobs;
      for (const s of sessions.values()) s.leave();
    },
    close() {
      listener.close();
      for (const s of sockets) s.destroy();
    },
  };
}
