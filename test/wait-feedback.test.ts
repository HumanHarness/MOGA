// An agent outside MOGA (any MCP client, the CLI) waits for a person's feedback with wait_feedback: it returns as soon
// as a note has something new for it, with the inbox, and after its seconds with nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const dir = jsonProject();
const agent = createContext(dir);
agent.surface = 'mcp';
agent.client = 'test-agent';
const person = createContext(dir);
person.surface = 'http';
const run = (ctx: typeof agent, name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('wait_feedback returns when a person leaves a note, and times out with nothing new', async () => {
  // what is there already is read first
  await run(agent, 'inbox', { all: true });
  const quiet = await run(agent, 'wait_feedback', { seconds: 1 });
  assert.equal(quiet.timeout, true);
  assert.deepEqual(quiet.notes, []);

  const waiting = run(agent, 'wait_feedback', { seconds: 20 });
  await new Promise((ok) => setTimeout(ok, 300));
  const n = await run(person, 'add_note', { composition: 'teaser', t: 1.2, text: '标题再大一点' });
  const got = await waiting;
  assert.equal(got.timeout, undefined);
  assert.ok(got.waited < 5);
  assert.deepEqual(
    got.notes.map((x: any) => x.id),
    [n.id],
  );
  // it read them: the next wait finds nothing new
  assert.equal((await run(agent, 'wait_feedback', { seconds: 1 })).timeout, true);
});

test('notes a person holds reach no agent until they hand the batch over, then all at once', async () => {
  await run(agent, 'inbox', { all: true });
  const a = await run(person, 'add_note', { composition: 'teaser', t: 1, text: '第一条', held: true });
  const b = await run(person, 'add_note', { composition: 'teaser', t: 2, text: '第二条', held: true });
  assert.equal(a.held, true);
  // the person sees them; an agent sees none of them anywhere
  assert.ok((await run(person, 'list_notes', { composition: 'teaser' })).some((n: any) => n.id === a.id));
  assert.ok(!(await run(agent, 'list_notes', { composition: 'teaser' })).some((n: any) => n.id === a.id));
  assert.ok(!(await run(agent, 'timeline', { composition: 'teaser' })).notes.some((n: any) => n.id === b.id));
  assert.ok(!(await run(agent, 'trail', { composition: 'teaser' })).notes.some((n: any) => n.id === b.id));
  assert.equal((await run(agent, 'wait_feedback', { seconds: 1 })).timeout, true);
  // an agent cannot hold its own notes
  const own = await run(agent, 'add_note', { composition: 'teaser', t: 3, text: '查一下', held: true });
  assert.equal(own.held, undefined);

  const waiting = run(agent, 'wait_feedback', { seconds: 20 });
  await new Promise((ok) => setTimeout(ok, 300));
  assert.deepEqual((await run(person, 'hand_feedback', { composition: 'teaser' })).handed, 2);
  const got = await waiting;
  assert.deepEqual(got.notes.map((x: any) => x.id).sort(), [a.id, b.id].sort());
});

test('a held note is reworded in place until it is handed, then keeps its words', async () => {
  const a = await run(person, 'add_note', { composition: 'teaser', t: 1, text: '标题慢', held: true });
  await run(person, 'edit_held_note', { id: a.id, text: '标题出来得太慢', mentions: ['composition:teaser'] });
  const now = (await run(person, 'list_notes', { composition: 'teaser' })).find((n: any) => n.id === a.id);
  assert.equal(now.text, '标题出来得太慢');
  assert.deepEqual(now.mentions, ['composition:teaser']);
  assert.equal(now.held, true);
  await run(person, 'hand_feedback', { composition: 'teaser', ids: [a.id] });
  await assert.rejects(run(person, 'edit_held_note', { id: a.id, text: '改不了' }), /not a held note/);
});

test('the Studio sees an agent waiting, sends one note on its own, and sees when an agent read what it handed', async () => {
  await run(agent, 'inbox', { all: true });
  const a = await run(person, 'add_note', { composition: 'teaser', t: 1, text: '只发这条', held: true });
  const b = await run(person, 'add_note', { composition: 'teaser', t: 2, text: '这条留着', held: true });

  const waiting = run(agent, 'wait_feedback', { seconds: 20 });
  await new Promise((ok) => setTimeout(ok, 300));
  // waiting, by its program's name
  assert.deepEqual((await run(person, 'feedback_state', { composition: 'teaser' })).waiting, [{ client: 'test-agent' }]);
  assert.equal((await run(person, 'hand_feedback', { composition: 'teaser', ids: [a.id] })).handed, 1);
  const got = await waiting;
  assert.deepEqual(
    got.notes.map((x: any) => x.id),
    [a.id],
  );
  const s = await run(person, 'feedback_state', { composition: 'teaser' });
  assert.ok(s.read.includes(a.id));
  assert.ok(!s.read.includes(b.id));
  // the other is still held
  assert.equal((await run(person, 'list_notes', { composition: 'teaser' })).find((n: any) => n.id === b.id).held, true);
});

test('notes handed to the built-in agent reach it alone, never an agent outside MOGA', async () => {
  const builtIn = createContext(dir);
  builtIn.surface = 'mcp';
  (builtIn as any).by = { chat: 'chat-1' };
  await run(agent, 'inbox', { all: true });
  const a = await run(person, 'add_note', { composition: 'teaser', t: 1, text: '给内置的', held: true });
  assert.equal((await run(person, 'hand_feedback', { composition: 'teaser', ids: [a.id], to: 'chat' })).handed, 1);
  assert.ok((await run(builtIn, 'timeline', { composition: 'teaser' })).notes.some((n: any) => n.id === a.id));
  assert.ok(!(await run(agent, 'timeline', { composition: 'teaser' })).notes.some((n: any) => n.id === a.id));
  assert.ok(!(await run(agent, 'list_notes', { composition: 'teaser' })).some((n: any) => n.id === a.id));
  assert.equal((await run(agent, 'wait_feedback', { seconds: 1 })).timeout, true);
  assert.equal((await run(person, 'list_notes', { composition: 'teaser' })).find((n: any) => n.id === a.id).toChat, true);
});
