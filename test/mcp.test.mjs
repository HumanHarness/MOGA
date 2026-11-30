import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.mjs';
import { REPO, tmpProject } from './helpers.mjs';

test('MCP exposes every operation and returns rendered frames as images', async () => {
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'cli/moga.mjs'), 'mcp', '--project', tmpProject()], env: process.env }),
  );
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), registry.operations.map((o) => o.name).sort());
    const lint = await client.callTool({ name: 'lint', arguments: { composition: 'teaser', render: false } });
    assert.equal(JSON.parse(lint.content[0].text).errors, 0);
    const still = await client.callTool({ name: 'still', arguments: { asset: 'ctaButton', t: [1] } });
    assert.equal(still.content[1]?.type, 'image', still.content[0].text);
    const bad = await client.callTool({ name: 'get_asset', arguments: { name: 'missing' } });
    assert.equal(bad.isError, true);
  } finally {
    await client.close();
  }
});
