// A turn's lint that outlasts the turn is kept for the conversation's next message. It runs through the turn's MCP
// server, so that server stays up until the lint is done; and a request to a server that ended fails rather than
// waiting for ever. Before, the turn closed the server under the lint, and the next message waited on it for good: under
// load (a lint slower than its wait) a chat's second message never got an answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apiTurn } from '../agent/api-chat.ts';
import { mcpTools } from '../agent/engines.ts';
import { CLI } from '../ops/project.ts';

test('a lint left for the next message keeps its tools open until it is done; the next message gets its errors', { timeout: 10_000 }, async (t) => {
  process.env.MOGA_LINT_WAIT_MS = '20';
  t.after(() => delete process.env.MOGA_LINT_WAIT_MS);
  const asked: any[] = [];
  const replies = [
    {
      role: 'assistant',
      content: '放大了',
      tool_calls: [
        { id: 'a', type: 'function', function: { name: 'move_camera', arguments: '{"composition":"teaser","layer":"headline","props":{"fontSize":400}}' } },
      ],
    },
    { role: 'assistant', content: '改小了' },
  ];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: replies[asked.length - 1] }] });
  });
  // as an MCP server: once closed, what it was still doing never answers
  let closed = false;
  const tools = {
    list: async () => [
      { name: 'move_camera', inputSchema: { type: 'object' } },
      { name: 'lint', inputSchema: { type: 'object' } },
    ],
    call: async (name: string) => {
      if (name !== 'lint') return { ok: true, text: '{"saved":"1 elements"}' };
      await new Promise((r) => setTimeout(r, 100));
      if (closed) await new Promise(() => {});
      return {
        ok: true,
        text: JSON.stringify({ errors: 1, issues: [{ rule: 'layout/overflow', severity: 'error', layer: 'headline', message: 'runs off' }] }),
      };
    },
    close() {
      closed = true;
    },
  };
  const api = { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' as const };
  const turn = { system: 's', conversation: 'later', projectDir: '', repo: '' };
  const first = await apiTurn(api, tools, { ...turn, prompt: 'p' }, () => {});
  assert.equal(first.text, '放大了');
  assert.equal(closed, false, 'open while its lint runs');
  await apiTurn(api, tools, { ...turn, prompt: '再看看', transcript: first.transcript }, () => {});
  assert.match(asked[1].messages.at(-1).content, /layout\/overflow on headline[\s\S]*from your last turn[\s\S]*再看看$/);
  assert.equal(closed, true, 'closed after');
});

test('a request to an MCP server that ended fails, sent before it ended or after', { timeout: 10_000 }, async () => {
  // a server that answers the handshake and then nothing
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-mcp-'));
  fs.mkdirSync(path.dirname(path.join(repo, CLI)), { recursive: true });
  fs.writeFileSync(
    path.join(repo, CLI),
    `require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => {
      const m = JSON.parse(l);
      if (m.method === 'initialize') console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }));
      if (m.method === 'tools/list') console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'lint' }] } }));
    });`,
  );
  if (CLI.endsWith('.ts')) fs.writeFileSync(path.join(repo, 'package.json'), '{"type":"commonjs"}');
  const tools = mcpTools({ system: '', prompt: '', conversation: 'c', projectDir: repo, repo });
  assert.deepEqual(
    (await tools.list()).map((x) => x.name),
    ['lint'],
  );
  const waiting = tools.call('lint', {});
  tools.close();
  await assert.rejects(waiting, /MCP server ended/);
  await assert.rejects(tools.call('lint', {}), /MCP server ended/);
});
