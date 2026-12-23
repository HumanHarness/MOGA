// Each desktop MCP session stays on the project named by its URL. The running app owns the renderer and sync.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Context } from '../ops/context.ts';
import { createMcpServer } from './server.ts';

const sessions = new Map<string, { ctx: Context; serve(req: IncomingMessage, res: ServerResponse): Promise<void> }>();

/** Agents connected now: a serve with one does not leave (server/shared-serve.ts). */
export const sessionsOpen = () => sessions.size;

export async function serveProjectMcp(ctx: Context, req: IncomingMessage, res: ServerResponse) {
  const id = req.headers['mcp-session-id'];
  if (id !== undefined) {
    const session = typeof id === 'string' && sessions.get(id);
    if (session && session.ctx === ctx) return session.serve(req, res);
    res.writeHead(404).end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST' }).end();
    return;
  }
  const { server } = createMcpServer(ctx, { fixedProject: true });
  // A harness that exits without DELETE releases its session after half an hour without a request.
  const idle = setTimeout(() => void server.close(), 30 * 60_000).unref();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: randomUUID,
    enableJsonResponse: true,
    onsessioninitialized: (key) => {
      sessions.set(key, { ctx, serve });
    },
  });
  async function serve(request: IncomingMessage, response: ServerResponse) {
    idle.refresh();
    await transport.handleRequest(request, response);
  }
  server.onclose = () => {
    clearTimeout(idle);
    if (transport.sessionId) sessions.delete(transport.sessionId);
  };
  await server.connect(transport);
  try {
    await serve(req, res);
  } finally {
    if (!transport.sessionId) await server.close();
  }
}
