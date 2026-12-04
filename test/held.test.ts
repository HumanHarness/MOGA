// A message sent while the agent answers: it steers the turn (read before the next step, the turn goes on with it), or
// with queue waits for a turn of its own; until read it can be taken back. The model is a stub of the OpenAI chat API
// that holds each answer until the test lets it go.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpProject } from './helpers.ts';

const seen: any[] = [];
let srv: http.Server;
let run: (name: string, input: Record<string, unknown>) => Promise<any>;
let chats: any;
// each request waits here until the test lets it answer
const gates: (() => void)[] = [];
const asked = () => new Promise<void>((r) => setTimeout(r, 20)).then(() => gates.length);
const until = async (n: number) => {
  for (let k = 0; k < 500 && (await asked()) < n; k++);
  assert.ok(gates.length >= n, `expected ${n} requests, saw ${gates.length}`);
};

before(async () => {
  srv = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const b = JSON.parse(body);
    seen.push(b);
    await new Promise<void>((r) => gates.push(r));
    const users = b.messages.filter((m: any) => m.role === 'user').map((m: any) => String(m.content));
    const message = { role: 'assistant', content: `答 ${users.length}：${users.at(-1).split('\n').at(-1)}` };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  process.env.MOGA_AGENT_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`;
  process.env.OPENCODE_GO_API_KEY ||= 'test';
  delete process.env.NODE_USE_ENV_PROXY;
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(tmpProject());
  run = (name, input) => registry.run(name, input, ctx);
  chats = ctx.chats;
});
after(() => srv?.close());

const wait = async (chat: string) => {
  for (let k = 0; k < 500; k++) {
    const c = await run('get_chat', { id: chat });
    if (!c.messages.some((m: any) => m.status === 'running') && !c.messages.some((m: any) => m.later === 'pending' || m.later === 'queued')) return c;
    gates.splice(0).forEach((g) => g());
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('the turns did not end');
};

test('a message sent while the agent answers steers the turn: the next step reads it and the reply answers both', async () => {
  gates.length = 0;
  seen.length = 0;
  const c = await run('new_chat', { engine: 'deepseek' });
  await chats.send({ chat: c.id, text: '把标题改红', background: true });
  await until(1);
  const s = await run('chat_send', { chat: c.id, text: '再大一点' });
  assert.equal(s.reply.later, 'pending');
  gates.shift()!();
  await until(1);
  // the same turn's next request carries the steered message
  assert.equal(seen.length, 2);
  assert.match(String(seen[1].messages.at(-1).content), /再大一点/);
  const done = await wait(c.id);
  const roles = done.messages.map((m: any) => `${m.role}${m.later ? ':' + m.later : ''}`);
  assert.deepEqual(roles, ['user', 'agent', 'user:steered']);
  assert.match(done.messages[1].text, /再大一点/);
});

test('a queued message waits for its own turn, and one not yet read can be taken back', async () => {
  gates.length = 0;
  seen.length = 0;
  const c = await run('new_chat', { engine: 'deepseek' });
  await chats.send({ chat: c.id, text: '第一件', background: true });
  await until(1);
  const q = await run('chat_send', { chat: c.id, text: '第二件', queue: true });
  const gone = await run('chat_send', { chat: c.id, text: '算了这个不要', queue: true });
  assert.equal(q.reply.later, 'queued');
  await run('withdraw_message', { chat: c.id, message: gone.reply.id });
  await assert.rejects(run('withdraw_message', { chat: c.id, message: gone.reply.id }), /not waiting/);
  const done = await wait(c.id);
  assert.deepEqual(
    done.messages.map((m: any) => [m.role, m.text.split('\n').at(-1)]),
    [
      ['user', '第一件'],
      ['agent', '答 1：第一件'],
      ['user', '第二件'],
      ['agent', '答 2：第二件'],
    ],
  );
  // the queued one was not steered into the first turn
  assert.ok(!String(JSON.stringify(seen[0].messages)).includes('第二件'));
});
