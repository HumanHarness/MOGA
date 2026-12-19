// What the axis handles wrote on Kiko's depth (#2000), read back as the built-in Agent and an MCP client read it: the
// real chat loop with only the model's answers scripted (no model credentials), and `moga mcp` over stdio. Both call
// element_params on the card at each moment a drag was at; the values come back as they are in the file.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { DEEPSEEK } from '../agent/engines.ts';
import type { Context } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';

type Own = { x: number; y: number; z: number };
const own = (text: string): Own => {
  const now = (JSON.parse(text) as { now?: Record<string, unknown> }).now ?? {};
  return { x: Number(now.x), y: Number(now.y), z: Number(now.z) };
};

/** The card's own x, y and z at each of `times`, as the Agent read them. */
export async function agentReads(ctx: Context, composition: string, element: string, times: number[]): Promise<Own[]> {
  const steps = times.map((t) => ['element_params', { composition, element, t }] as const);
  const said: Own[] = [];
  let n = 0;
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    // the answer to the step before is the last message the loop sends
    if (n > 0 && n <= steps.length) said.push(own(String(JSON.parse(body).messages.at(-1).content)));
    const step = steps[n++];
    const message = step
      ? {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call' + n, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }],
        }
      : { role: 'assistant', content: '卡片的位置已读出。' };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
  });
  const url = DEEPSEEK.url,
    key = process.env.OPENCODE_GO_API_KEY;
  try {
    await new Promise<void>((ready, reject) => model.once('error', reject).listen(0, '127.0.0.1', ready));
    const addr = model.address();
    assert(addr && typeof addr !== 'string');
    DEEPSEEK.url = 'http://127.0.0.1:' + addr.port + '/v1';
    process.env.OPENCODE_GO_API_KEY = 'local-test';
    const chat = ctx.chats.create({ engine: 'deepseek' }, composition, 'Kiko');
    await registry.run('chat_send', { chat: chat.id, text: '卡片现在在哪里？读一下它在这几个时刻的 x、y、z。' }, ctx);
    const reply = ctx.chats.get(chat.id).messages.at(-1)!;
    assert.equal(reply.status, 'done');
    assert.deepEqual(
      reply.tools?.filter((t) => t.ok).map((t) => t.name),
      times.map(() => 'element_params'),
    );
    assert.equal(said.length, times.length);
    return said;
  } finally {
    DEEPSEEK.url = url;
    if (key === undefined) delete process.env.OPENCODE_GO_API_KEY;
    else process.env.OPENCODE_GO_API_KEY = key;
    model.closeAllConnections();
    model.close();
  }
}

/** The same, as an MCP client reads them (`moga mcp --project`, over stdio). */
export async function mcpReads(dir: string, composition: string, element: string, times: number[]): Promise<Own[]> {
  const c = new Client({ name: 'axis-qa', version: '1' });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { PATH: process.env.PATH!, HOME: process.env.HOME!, MOGA_HOME: process.env.MOGA_HOME!, MOGA_ANALYTICS: '0' },
    }),
  );
  try {
    const names = (await c.listTools()).tools.map((t) => t.name);
    const out: Own[] = [];
    for (const t of times) {
      const input = { composition, element, t };
      const r = await c.callTool(
        names.includes('element_params') ? { name: 'element_params', arguments: input } : { name: 'run', arguments: { name: 'element_params', input } },
      );
      const text = (r.content as { text: string }[])[0]!.text;
      assert.ok(!r.isError, text.slice(0, 240));
      out.push(own(text));
    }
    return out;
  } finally {
    await c.close();
  }
}
