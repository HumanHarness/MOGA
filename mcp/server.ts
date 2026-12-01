// MOGA MCP server: one tool per registry operation, same names, same JSON Schemas.
// Renders come back as images so a model can look at the frame it just changed.
import fs from 'node:fs';
import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { registry, OPS } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';

type Content = { type: 'text'; text: string } | { type: 'image'; mimeType: string; data: string };

export function createMcpServer(ctx: Context) {
  const server = new Server({ name: 'moga', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: registry.operations.map((o) => ({
      name: o.name,
      description: o.description,
      inputSchema: o.input,
      annotations: { readOnlyHint: !o.mutates, destructiveHint: false, idempotentHint: !o.mutates },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    try {
      const result = await registry.run(name, args || {}, { ...ctx, surface: 'mcp' });
      const content: Content[] = [{ type: 'text', text: JSON.stringify(result, null, 2) }];
      if (OPS[name] && OPS[name].image) {
        const files = (Array.isArray(result) ? result : [result])
          .map((r) => (r as { file?: string })?.file)
          .filter((f): f is string => !!f)
          .slice(0, 4);
        for (const f of files)
          content.push({ type: 'image', mimeType: 'image/png', data: fs.readFileSync(path.resolve(ctx.project.dir, f)).toString('base64') });
      }
      return { content };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: (e as Error).message }] };
    }
  });
  return server;
}

export async function serveStdio(projectDir?: string, by?: Context['by']) {
  const ctx: Context = { ...createContext(projectDir), ...(by ? { by } : {}) };
  const server = createMcpServer(ctx);
  await server.connect(new StdioServerTransport());
  const bye = async () => {
    await ctx.renderer.close();
    process.exit(0);
  };
  process.stdin.on('close', bye);
  process.on('SIGTERM', bye);
}
