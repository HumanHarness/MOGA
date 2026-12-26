// The MCP server on a computer (mcp/server.ts) hands an agent the frame it asked to look at as a picture, not as the
// path of a file; an older project is put in TSX first, as it is when the Studio opens it.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { jsonProject, REPO } from './helpers.ts';

test('MCP returns rendered frames as images, of an older project too', async () => {
  const dir = jsonProject();
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: process.env as Record<string, string>,
    }),
  );
  try {
    const result = await client.callTool({ name: 'look', arguments: { composition: 'teaser', t: [1] } });
    const content = result.content as { type: string; text?: string }[];
    assert.equal(content[1]?.type, 'image', content[0]!.text);
    assert.ok(fs.existsSync(path.join(dir, 'compositions/teaser.tsx')));
    assert.ok(fs.existsSync(path.join(dir, 'archive/json/assets/ctaButton.json')));
    assert.ok(!fs.existsSync(path.join(dir, 'assets/ctaButton.json')));
  } finally {
    await client.close();
  }
});
