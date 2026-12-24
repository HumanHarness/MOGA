// `moga mcp`: an agent's way to the one `moga serve` of this MOGA home (docs/decisions/shared-serve.md#loss). It finds the
// serve or starts it, says who it is for, and passes the agent's messages on and the answers back. It runs no operation
// and loads none of them (test/agent-surface.test.ts). A serve can go, and a connection can end while both live: it then
// comes back by itself and sends again what was not answered, and the agent sees a slower call. When no serve can be
// had, the agent is told why.
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { MOGA_VERSION } from '../core/extension-manifest.ts';
import { SERVE_PROTOCOLS } from '../core/serve-info.ts';
import { wantServe } from '../ops/shared-serve.ts';
import { AGAIN, hear, say, type FromServe, type Hello, type Message } from './channel.ts';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How long it tries to come back before what the agent waits for is answered with the reason; it goes on trying on the next message. */
const BACK_MS = 60_000;

/** A request of the agent's not answered yet. `sent`: the first serve it was sent to, which may have begun it. */
type Asked = { message: Message; project: string | null; sent?: string };

export function forward(flags: Record<string, string | true>): void {
  const [chat, message] = typeof flags.by === 'string' ? flags.by.split(':') : [];
  const hello: Hello = {
    protocols: SERVE_PROTOCOLS,
    version: MOGA_VERSION,
    session: 's' + randomUUID(),
    cwd: process.cwd(),
    ...(typeof flags.project === 'string' ? { project: flags.project } : {}),
    ...(chat && message ? { by: { chat, message } } : {}),
    ...(flags.lint === 'end' ? { lintAtEnd: true } : {}),
    ...(process.env.MOGA_MCP_TOOLS === 'all' ? { allTools: true } : {}),
  };
  const waiting = new Map<string | number, Asked>();
  /** what the agent said to begin its session: a serve that does not know the session is told it again */
  let initialize: Message | undefined;
  let initialized: Message | undefined;
  /** the first serve answered it: the next one's answer to it is not the agent's */
  let begun = false;
  let project: string | null = null;
  let serve: net.Socket | null = null;
  /** the serve it is on: its pid and start */
  let which = '';
  /** the serve it came to last is leaving, after this many jobs */
  let leaving: number | null = null;
  let coming: Promise<void> | null = null;

  const answer = (m: Message) => say(process.stdout, m);
  const send = (id: string | number, a: Asked) => {
    const again = a.sent && a.sent !== which && a.message.method === 'tools/call';
    const { params } = a.message;
    say(serve!, again ? { ...a.message, params: { ...params, _meta: { ...params?._meta, [AGAIN]: { project: a.project } } } } : a.message);
    a.sent ??= which;
  };

  /** One connection to the serve, from its hello to its welcome. Null: that serve is leaving, or left. */
  const connect = (channel: string) =>
    new Promise<{ socket: net.Socket; known: boolean } | null>((ok, fail) => {
      const socket = net.connect(channel);
      socket.on('error', () => {}); // its close follows
      socket.on('close', () => {
        ok(null);
        if (serve !== socket) return;
        serve = null;
        if (waiting.size) comeBack();
      });
      socket.on('connect', () => say(socket, { moga: { hello } }));
      hear(socket, (m, own) => {
        if (own) {
          const said = own as FromServe;
          if ('welcome' in said) {
            project = said.welcome.project;
            if (project) hello.project = project;
            ok({ socket, known: said.welcome.known });
          } else if ('refused' in said) {
            fail(new Error(said.refused));
            socket.destroy();
          } else if ('later' in said) {
            leaving = said.later;
            socket.destroy();
          } else if ('not' in said) {
            const a = waiting.get(said.not);
            if (a?.sent === which) a.sent = undefined;
          } else if ('project' in said) {
            project = said.project;
            if (project) hello.project = project;
          }
          return;
        }
        if (m.id !== undefined && m.method === undefined) {
          say(socket, { moga: { got: m.id } });
          if (m.id === initialize?.id && begun) return;
          if (m.id === initialize?.id) begun = !m.error;
          // one that was sent again can be answered twice
          if (!waiting.delete(m.id)) return;
        }
        answer(m);
      });
    });

  const come = async () => {
    const end = Date.now() + BACK_MS;
    for (;;) {
      const info = await wantServe(null, flags.desktop ? ['--desktop'] : []);
      leaving = null;
      const at = await connect(info.channel);
      if (at && !at.socket.destroyed) {
        serve = at.socket;
        which = `${info.pid} ${info.started}`;
        if (!at.known && begun) {
          say(serve, initialize!);
          if (initialized) say(serve, initialized);
        }
        for (const [id, a] of waiting) send(id, a);
        return;
      }
      if (Date.now() > end) {
        const first = leaving ? `, once the older one has finished ${leaving === 1 ? 'the job' : `the ${leaving} jobs`} it has` : '';
        throw new Error(leaving === null ? 'MOGA does not let this agent in' : `a newer MOGA takes over${first}: try again then`);
      }
      await pause(100);
    }
  };
  const comeBack = () => {
    coming ??= come()
      .catch((e: Error) => {
        // every request is answered: an agent told nothing waits for ever
        for (const [id, a] of waiting) {
          const begun = a.sent && a.message.method === 'tools/call' ? ' It may have done this before it was lost: look before you call it again.' : '';
          answer({ jsonrpc: '2.0', id, error: { code: -32000, message: `MOGA could not be reached: ${e.message}.${begun}` } });
        }
        waiting.clear();
      })
      .finally(() => {
        coming = null;
        // it went again before this ended
        if (!serve && waiting.size) comeBack();
      });
  };

  hear(process.stdin as unknown as net.Socket, (m) => {
    if (m.method === 'initialize') initialize = m;
    if (m.method === 'notifications/initialized') initialized = m;
    if (m.id !== undefined && m.method !== undefined) {
      const a: Asked = { message: m, project };
      waiting.set(m.id, a);
      if (serve) send(m.id, a);
      else comeBack();
    } else {
      // one it no longer waits for is not sent again
      if (m.method === 'notifications/cancelled') waiting.delete((m.params as { requestId?: string | number }).requestId!);
      if (serve) say(serve, m);
    }
  });
  const bye = () => {
    if (!serve) process.exit(0);
    say(serve, { moga: { bye: true } });
    serve.end(() => process.exit(0));
  };
  process.stdin.on('close', bye);
  process.on('SIGTERM', bye);
}
