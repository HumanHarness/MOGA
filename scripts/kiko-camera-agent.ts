// A deterministic agent turn for the native Kiko journey and the four MCP clients. No model credentials.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { DEEPSEEK } from '../agent/engines.ts';
import { registry } from '../ops/registry.ts';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createMcpServer } from '../mcp/server.ts';
import type { Context } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';

export async function kikoCamera(ctx: Context, mode: 'external' | 'design' | 'compose' | 'edit') {
  const dir = ctx.project.dir,
    composition = 'acceptance';
  const chat = mode === 'external' ? undefined : ctx.chats.create({ engine: 'api', ...(mode === 'design' ? {} : { mode }) }, composition, 'Kiko');
  const c = new Client({ name: 'camera-qa', version: '1' });
  const server = chat ? createMcpServer(ctx, { by: { chat: chat.id, message: 'question' } }).server : undefined;
  try {
    if (server) {
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.connect(a);
      await c.connect(b);
    } else
      await c.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
          env: { PATH: process.env.PATH!, HOME: process.env.HOME!, MOGA_HOME: process.env.MOGA_HOME!, MOGA_ANALYTICS: '0', MOGA_FILE_MANAGER: 'off' },
        }),
      );
    const names = (await c.listTools()).tools.map((t) => t.name);
    const calls: { name: string; input: Record<string, unknown>; ok: boolean; at: number }[] = [];
    const call = async (name: string, input: Record<string, unknown>) => {
      const request = names.includes(name) ? { name, arguments: input } : { name: 'run', arguments: { name, input } };
      const r = await c.callTool(request);
      const text = (r.content as { text: string }[])[0]!.text;
      assert.ok(!r.isError, mode + ' ' + name + ' ' + text.slice(0, 240));
      calls.push({ name: request.name, input: request.arguments, ok: true, at: 0 });
      return text;
    };
    for (const name of ['get_composition', 'put_composition']) assert.ok(!names.includes(name));
    assert.equal(JSON.parse(await call('element_params', { composition, element: 'kiko' })).element, 'kiko');
    if (!names.includes('camera_rig')) {
      const available = await call('load_tools', { names: ['camera_rig', 'move_camera', 'look_at'] });
      for (const n of ['camera_rig', 'move_camera', 'look_at']) assert.match(available, new RegExp(n + ': '));
    }
    if (mode !== 'external') await kikoCameraTurn(ctx, mode);
    else {
      const file = path.join(dir, 'compositions', composition + '.tsx');
      fs.writeFileSync(file, orbit(fs.readFileSync(file, 'utf8')));
      assert.ok(JSON.parse(await call('wrote', { files: [file] })).commit);
      const result = JSON.parse(await call('lint', { composition }));
      assert.ok(!result.tree && !result.text);
    }
    for (const at of [0, 1, 2]) {
      const rig = JSON.parse(await call('camera_rig', { composition, camera: 'orbit', at }));
      assert.equal(rig.camera, 'orbit');
      assert.ok(Math.abs(rig.pose.eye[0] - (540 + 900 * Math.sin((at * Math.PI) / 12))) < 0.01);
      assert.ok(Math.abs(rig.pose.eye[2] - 900 * Math.cos((at * Math.PI) / 12)) < 0.01);
    }
    for (const [element, attr, t] of [
      ['orbit', 'lens', 1],
      ['pivot', 'rotateY', 2],
    ] as const) {
      const url = new URL(JSON.parse(await call('link', { composition, element, attr, t })).desktop);
      assert.equal(url.protocol, 'moga:');
      for (const [key, value] of Object.entries({ element, attr, t })) assert.equal(url.searchParams.get(key), String(value));
    }
    return calls;
  } finally {
    await c.close();
    await server?.close();
  }
}

function orbit(text: string) {
  return text.replace(
    '</Composition>',
    `<Null id="pivot" x={540} y={320} rotateY={[{at:0,value:0},{at:2,value:30},{at:4,value:0}]} />
 <Camera id="orbit" parent="pivot" x={0} y={0} z={900} lens={900}/>
 </Composition>`,
  );
}

/** Drive the real chat loop and its MCP subprocess. Only the model responses are scripted. */
export async function kikoCameraTurn(ctx: Context, mode: 'compose' | 'edit' | 'design' = 'compose') {
  const composition = 'acceptance';
  const oldText = '</Composition>';
  const steps: [string, unknown][] = [
    ['read', { path: 'compositions/acceptance.tsx' }],
    ['element_params', { composition, element: 'kiko' }],
    ['load_tools', { names: ['camera_rig'] }],
    ['edit', { path: 'compositions/acceptance.tsx', edits: [{ oldText, newText: orbit(oldText) }] }],
    ...[0, 1, 2].map((at): [string, unknown] => ['run', { name: 'camera_rig', input: { composition, camera: 'orbit', at } }]),
    ['link', { composition, element: 'orbit', attr: 'lens', t: 1 }],
    ['link', { composition, element: 'pivot', attr: 'rotateY', t: 2 }],
  ];
  let n = 0;
  let schema = '';
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (steps[n - 1]?.[0] === 'load_tools') schema = JSON.parse(body).messages.at(-1).content;
    const step = steps[n++];
    const message = step
      ? {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call' + n, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }],
        }
      : { role: 'assistant', content: '相机跟随 pivot，在第 2 秒转到 30°，第 4 秒回到正面。' };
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
    const chat = ctx.chats.create({ engine: 'deepseek', ...(mode === 'design' ? {} : { mode }) }, composition, 'Kiko');
    await registry.run('chat_send', { chat: chat.id, text: '让相机围绕 Kiko 转 30°，再回到正面。' }, ctx);
    const reply = ctx.chats.get(chat.id).messages.at(-1)!;
    assert.equal(reply.status, 'done');
    assert.match(schema, /camera_rig: [\s\S]*input: .*camera/);
    assert.deepEqual(
      reply.tools?.filter((t) => t.ok).map((t) => t.name),
      ['read', 'element_params', 'edit', 'camera_rig', 'camera_rig', 'camera_rig', 'link', 'link'],
    );
    return reply.id;
  } finally {
    DEEPSEEK.url = url;
    if (key === undefined) delete process.env.OPENCODE_GO_API_KEY;
    else process.env.OPENCODE_GO_API_KEY = key;
    model.closeAllConnections();
    model.close();
  }
}
