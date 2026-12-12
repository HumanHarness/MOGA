// chat_send, withdraw_message, answer_agent, chat_context, resolve_assignment, mark_read and presence_set over HTTP and the
// Studio's Hono client, the calls the chat panel, the review notes and each Studio window make: each talks to the
// conversations, notes and windows of the project the request URL names, answers what it did, and keeps its refusals'
// words. The model is a stub server speaking the OpenAI chat API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { requestOperation } from '../studio/operation-client.ts';
import { tmpProject } from './helpers.ts';

test('a chat is talked to, notes are read and windows say where they are through HTTP and Hono', async (t) => {
  const model = http.createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Done.' } }] }));
  });
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => model.close());
  process.env.MOGA_AGENT_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`;
  process.env.OPENCODE_GO_API_KEY ||= 'test';
  delete process.env.NODE_USE_ENV_PROXY;
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });

  // a message goes to the conversation of the project the URL names, and its reply comes back
  const chat = (await registry.run('new_chat', { engine: 'deepseek' }, other)) as { id: string };
  const sent = await (await requestOperation(scoped, 'chat_send', { chat: chat.id, text: 'Make it shorter' })).json();
  assert.ok(sent.ok && 'reply' in sent.result);
  assert.deepEqual([sent.result.chat, sent.result.reply.role, sent.result.reply.status, sent.result.reply.text], [chat.id, 'agent', 'done', 'Done.']);
  assert.deepEqual(
    other.chats.get(chat.id).messages.map((m) => m.role),
    ['user', 'agent'],
  );
  const elsewhere = await (await requestOperation(base, 'chat_send', { chat: chat.id, text: 'Make it shorter' })).json();
  assert.deepEqual(elsewhere.ok ? null : elsewhere.error, `chat ${chat.id} not found`);
  const skill = await (await plain(scoped, 'chat_send', { chat: chat.id, text: 'x', skill: 'Not A Skill' })).json();
  assert.deepEqual([skill.ok, skill.error], [false, 'invalid input for chat_send: skill must match pattern "^[a-z0-9-]{1,64}$"']);

  // nothing waits to be taken back, and nothing was asked to be answered
  const read = sent.result.reply.id;
  const withdrawn = await (await requestOperation(scoped, 'withdraw_message', { chat: chat.id, message: read })).json();
  assert.deepEqual(withdrawn.ok ? null : withdrawn.error, `message ${read} is not waiting: it was read already, or is not in this conversation`);
  const noMessage = await (await plain(scoped, 'withdraw_message', { chat: chat.id })).json();
  assert.deepEqual([noMessage.ok, noMessage.error], [false, "invalid input for withdraw_message: input must have required property 'message'"]);
  const answered = await (await requestOperation(scoped, 'answer_agent', { chat: chat.id, ask: 'ask1', allow: true })).json();
  assert.deepEqual(answered.ok ? null : answered.error, 'nothing asked as "ask1" in this conversation');
  const allow = await (await plain(scoped, 'answer_agent', { chat: chat.id, ask: 'ask1', allow: 'yes' })).json();
  assert.match(allow.error, /^invalid input for answer_agent: allow must be boolean/);

  // how full the conversation's context is, and a new one's
  const full = await (await requestOperation(scoped, 'chat_context', { chat: chat.id })).json();
  assert.ok(full.ok);
  assert.equal(full.result.engine, 'deepseek');
  assert.ok(full.result.used > 0 && full.result.window > full.result.used && full.result.parts.length > 0);
  const fresh = await (await requestOperation(base, 'chat_context', { engine: 'deepseek' })).json();
  assert.ok(fresh.ok && fresh.result.used > 0 && fresh.result.cost === undefined);
  const engine = await (await plain(base, 'chat_context', { engine: 'gpt' })).json();
  assert.deepEqual([engine.ok, engine.error], [false, 'invalid input for chat_context: engine must be one of "api", "claude", "codex", "deepseek"']);

  // a conversation that is no orchestrator's assignment is not resolved
  const resolved = await (await requestOperation(scoped, 'resolve_assignment', { orchestrator: chat.id, chat: chat.id })).json();
  assert.deepEqual(resolved.ok ? null : resolved.error, `chat ${chat.id} is not an assignment of this orchestrator (the open ones are listed in each message)`);
  const noChat = await (await plain(scoped, 'resolve_assignment', {})).json();
  assert.deepEqual([noChat.ok, noChat.error], [false, "invalid input for resolve_assignment: input must have required property 'chat'"]);

  // a note on the project the URL names is read, and kept for later
  const note = (await registry.run('add_note', { composition: 'teaser', t: 1, text: 'Too fast' }, other)) as { id: string };
  const marked = await (await requestOperation(scoped, 'mark_read', { ids: [note.id] })).json();
  assert.deepEqual(marked.ok ? marked.result : null, { marked: 1, unread: false });
  const unread = await (await requestOperation(scoped, 'mark_read', { ids: [note.id], unread: true })).json();
  assert.deepEqual(unread.ok ? unread.result : null, { marked: 1, unread: true });
  const none = await (await requestOperation(base, 'mark_read', {})).json();
  assert.deepEqual(none.ok ? null : none.error, 'give ids, a composition, on, or all: true');
  const later = await (await plain(base, 'mark_read', { all: true, unread: 'yes' })).json();
  assert.match(later.error, /^invalid input for mark_read: unread must be boolean/);

  // a window says where it is on the project the URL names, and only that project lists it
  const said = await (
    await requestOperation(scoped, 'presence_set', { id: 'w1', name: 'Ada', state: 'looking', where: { composition: 'teaser', elements: ['headline'], t: 2 } })
  ).json();
  assert.ok(said.ok);
  const me = said.result.find((p) => p.id === 'window-w1');
  assert.deepEqual([me?.kind, me?.name, me?.state, me?.where], ['person', 'Ada', 'looking', { composition: 'teaser', elements: ['headline'], t: 2 }]);
  const here = await (await requestOperation(base, 'presence_set', { id: 'w2' })).json();
  assert.deepEqual(here.ok ? here.result.map((p) => p.id) : null, ['window-w2']);
  const state = await (await plain(scoped, 'presence_set', { id: 'w1', state: 'away' })).json();
  assert.deepEqual([state.ok, state.error], [false, 'invalid input for presence_set: state must be one of "here", "looking", "editing"']);
  await requestOperation(scoped, 'presence_set', { id: 'w1', gone: true });
  await requestOperation(base, 'presence_set', { id: 'w2', gone: true });
});
