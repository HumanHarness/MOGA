// node scripts/verify-branch-review.ts. A scripted loopback model drives the real chat turn and its MCP child.
// A second client uses the public stdio server. No model service, GPU, open Studio or existing project is needed.
import '../test/home.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { comparisonsOf } from '../studio/features/call-touches.ts';
import { requestOperation } from '../studio/operation-client.ts';

const root = fs.mkdtempSync(path.join(process.env.MOGA_HOME!, '..', 'project-'));
const entry = 'compositions/main.tsx';
const file = (name: string) => path.join(root, name);
const contents = (name: string) => fs.readFileSync(file(name), 'utf8');
const source =
  'export default (<Composition id="main" width={640} height={360} fps={30} duration={3}><Rect id="box" x={320} y={180} w={40} h={40} fill="#fa8072" /></Composition>);';
const url = (s: http.Server) => 'http://127.0.0.1:' + (s.address() as AddressInfo).port;
const edit = (branch: string, expected: string, x: number) => ({ branch, expected, path: entry, element: 'box', attr: 'x', value: '{' + x + '}' });
const names = ['fork_branch', 'set_branch_attr', 'read_branch', 'show_in_studio'];
type Call = { name: string; input: object };
type Pin = { composition: string; branch: string; version: string; title: string };
type Review = { compare: Pin[]; t: number };
type Result = { head?: string; files?: Record<string, string>; compare?: Pin[]; t?: number };

// Both clients must get the pins from actual tool results. The presentation order differs from creation order.
function* sequence(base: string, prefix: string, offset: number): Generator<Call, Review, Result> {
  const compare: Pin[] = [];
  for (const [i, title] of ['A', 'B', 'C', 'D'].entries()) {
    const branch = prefix + ' ' + title;
    const fork = yield { name: 'fork_branch', input: { branch, base } };
    assert.equal(fork.head, base);
    const x = offset + 100 * i;
    const change = yield { name: 'set_branch_attr', input: edit(branch, base, x) };
    const read = yield { name: 'read_branch', input: { branch, path: entry } };
    assert.ok(read.head && read.head !== base);
    assert.equal(read.head, change.head);
    assert.ok(read.files?.[entry]?.includes('x={' + x + '}'));
    compare.unshift({ composition: 'main', branch, version: read.head, title });
  }
  assert.equal(new Set(compare.map((p) => p.version)).size, 4);
  const input = { compare, t: 1.5 };
  const shown = yield { name: 'show_in_studio', input };
  assert.deepEqual({ compare: shown.compare, t: shown.t }, input);
  const request = JSON.parse(contents('out/show.json'));
  assert.deepEqual({ compare: request.compare, t: request.t }, input);
  return input;
}

let turn: ReturnType<typeof sequence>;
let chatReview: Review | undefined;
let fault: unknown;
let step = 0;
const model = http.createServer(async (req, res) => {
  let message: object;
  try {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { messages, tools } = JSON.parse(body);
    assert.ok(tools.some((t: { function: { name: string } }) => t.function.name === 'run'));
    const previous = messages.at(-1);
    if (step) assert.equal(previous.role, 'tool');
    const next = step ? turn.next(JSON.parse(previous.content)) : turn.next();
    if (next.done) {
      chatReview = next.value;
      message = { role: 'assistant', content: 'Four alternatives are ready.' };
    } else {
      const call = { id: 'branch' + ++step, type: 'function', function: { name: 'run', arguments: JSON.stringify(next.value) } };
      message = { role: 'assistant', content: null, tool_calls: [call] };
    }
  } catch (error) {
    fault = error;
    message = { role: 'assistant', content: 'Verification stopped.' };
  }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
});

async function verify() {
  fs.mkdirSync(file('compositions'), { recursive: true });
  fs.writeFileSync(file('moga.json'), '{"name":"Review proof"}');
  fs.writeFileSync(file(entry), source);
  process.env.MOGA_AGENT_URL = url(model) + '/v1';
  process.env.OPENCODE_GO_API_KEY = 'loopback-only';
  process.env.MOGA_AGENT_MODEL = 'branch-fixture';
  process.env.MOGA_ANALYTICS = '0';
  delete process.env.NODE_USE_ENV_PROXY;
  delete process.env.MOGA_MCP_TOOLS;
  const { DEEPSEEK } = await import('../agent/engines.ts');
  assert.equal(DEEPSEEK.url, url(model) + '/v1', 'Refusing to contact a non-fixture model');
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const { createHandler, listen } = await import('../server/http.ts');
  const ctx = createContext(root);
  const client = new Client({ name: 'branch-proof', version: '1' });
  const server = await listen(createHandler(ctx.project, { registry, ctx }));
  try {
    const api = url(server);
    const { id: base } = (await registry.run('snapshot', { name: 'Opening' }, ctx)) as { id: string };
    const history = contents('history/commits.jsonl');
    turn = sequence(base, 'Chat', 80);
    const made = await (await requestOperation(api, 'new_chat', { engine: 'deepseek', composition: 'main' })).json();
    if (!made.ok) throw new Error(made.error);
    const id = made.result.id;
    const answer = await (await requestOperation(api, 'chat_send', { chat: id, text: 'Compare four local branches at 1.5 s.' })).json();
    if (fault) throw fault;
    if (!answer.ok) throw new Error(answer.error);
    assert.ok('reply' in answer.result && answer.result.reply.status === 'done');
    assert.ok(chatReview);
    console.log('PASS  Built-in chat with scripted loopback model, four branches and one pinned request');

    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.resolve(import.meta.dirname, '../cli/moga.ts'), 'mcp', '--project', root],
        env: { MOGA_HOME: process.env.MOGA_HOME!, MOGA_ANALYTICS: '0' },
      }),
    );
    const tools = (await client.listTools()).tools;
    assert.ok(tools.some((t) => t.name === 'run'));
    const loaded = await client.callTool({ name: 'load_tools', arguments: { names } });
    assert.ok(!loaded.isError);
    for (const name of names) assert.ok(JSON.stringify(loaded.content).includes(name + ':'));
    const run = async (name: string, input: object) => {
      const result = await client.callTool({ name: 'run', arguments: { name, input } });
      const text = (result.content as { text: string }[])[0]!.text;
      if (result.isError) throw Error(name + ' failed. ' + text);
      return JSON.parse(text) as Result;
    };
    const plan = sequence(base, 'External', 120);
    let next = plan.next();
    while (!next.done) next = plan.next(await run(next.value.name, next.value.input));
    console.log('PASS  External stdio MCP with default tool discovery, four new branches in requested order');

    const pin = chatReview.compare[0]!;
    await assert.rejects(run('adopt_branch', { branch: pin.branch, expected: pin.version, composition: pin.composition }), /for the person/);
    const newer = await run('set_branch_attr', edit(pin.branch, pin.version, 500));
    assert.ok(newer.head && newer.head !== pin.version);
    const current = await run('read_branch', { branch: pin.branch, path: entry });
    assert.ok(current.head === newer.head && current.files?.[entry]?.includes('x={500}'));
    const prior = contents('out/show.json');
    await assert.rejects(run('show_in_studio', { compare: [pin, { ...pin, version: next.value.compare[0]!.version }] }), /does not retain version/);
    assert.equal(contents('out/show.json'), prior);
    const saved = await (await requestOperation(api, 'get_chat', { id })).json();
    if (!saved.ok) throw new Error(saved.error);
    const calls = saved.result.messages.at(-1)?.tools;
    assert.ok(calls?.length && calls.every((c) => c.ok));
    assert.deepEqual(
      calls.map((c) => c.name),
      [...chatReview.compare.flatMap(() => ['fork_branch', 'set_branch_attr', 'read_branch']), 'show_in_studio'],
    );
    const replay = comparisonsOf(calls);
    assert.deepEqual(replay, [chatReview]);
    for (const [i, p] of replay[0]!.compare.entries()) {
      assert.ok(p.branch);
      const query = new URLSearchParams({ tsx: entry, branch: p.branch, version: p.version });
      const r = await fetch(api + '/api/engine-source?' + query);
      assert.equal(r.status, 200);
      const data = (await r.json()) as { branch: string; version: string; entry: string; files: Record<string, string> };
      assert.deepEqual([data.branch, data.version], [p.branch, p.version]);
      assert.ok(data.files[data.entry]!.includes('x={' + (380 - i * 100) + '}'));
    }
    assert.equal(contents(entry), source);
    assert.equal(contents('history/commits.jsonl'), history);
    console.log('PASS  Saved reply still resolves all four original sources. Bad pin and agent adoption refused. Project and history unchanged.');
  } finally {
    await client.close();
    server.close();
    await ctx.renderer.close();
  }
}
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve));
try {
  await verify();
} finally {
  model.close();
}
