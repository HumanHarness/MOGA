// Render tests: need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.mjs';
import { createContext } from '../ops/context.mjs';
import { REPO, tmpProject } from './helpers.mjs';

const ctx = createContext(tmpProject());
const run = (name, input) => registry.run(name, input, ctx);
const probe = (f) => {
  const [w, h, n] = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=width,height,nb_read_frames',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, f),
  ])
    .toString()
    .trim()
    .split(',');
  return { w: +w, h: +h, frames: +n };
};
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

test('preview renders one scene small and fast, with a strip of frames', async () => {
  const p = await run('preview', { composition: 'teaser', scene: 'team' });
  assert.deepEqual([p.fromFrame, p.toFrame, p.frames], [80, 160, 80]);
  assert.deepEqual(probe(p.video), { w: 960, h: 540, frames: 80 });
  assert.match(p.file, /strip\.png$/);
});

test('render of a range is frame-exact and full size', async () => {
  const r = await run('render', { composition: 'teaser', from: '4b', to: '100f' });
  assert.deepEqual(probe(r.out), { w: 1920, h: 1080, frames: 20 });
});

test('stills name frames, and seconds, frames and beats hit the same frame', async () => {
  const s = await run('still', { composition: 'teaser', t: [2.667, '80f', '4b'] });
  assert.deepEqual(
    s.map((x) => x.frame),
    [80, 80, 80],
  );
  assert.match(s[0].file, /f00080\.png$/);
});
