// Render tests: need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.mjs';
import { createContext } from '../ops/context.mjs';
import { REPO, tmpProject } from './helpers.mjs';

const ctx = createContext(tmpProject());
const run = (name, input) => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test('render rules catch low contrast; the token fixes it', async () => {
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '#C9822B' } });
  const r = await run('lint', { composition: 'teaser' });
  assert.ok(r.issues.some((x) => x.rule === 'token/raw-color'));
  assert.ok(r.issues.some((x) => x.rule === 'a11y/contrast'));
  await run('set_props', { composition: 'teaser', scene: 'action', layer: 'ask', props: { color: '{color.onSurface}' } });
  assert.equal((await run('lint', { composition: 'teaser' })).issues.length, 0);
});

test('still renders PNGs headlessly for compositions and assets', async () => {
  const s = await run('still', { composition: 'teaser', t: [4.4] });
  assert.match(s[0].file, /\.png$/);
  const a = await run('still', { asset: 'botCard', t: [1.5], theme: 'dark' });
  assert.match(a[0].file, /dark\.png$/);
});

test('MCP returns rendered frames as images', async () => {
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'cli/moga.mjs'), 'mcp', '--project', tmpProject()], env: process.env }),
  );
  try {
    const still = await client.callTool({ name: 'still', arguments: { asset: 'ctaButton', t: [1] } });
    assert.equal(still.content[1]?.type, 'image', still.content[0].text);
  } finally {
    await client.close();
  }
});
