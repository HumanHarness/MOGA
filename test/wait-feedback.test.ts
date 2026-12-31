// An agent outside MOGA (any MCP client, the CLI) waits for a person's feedback with wait_feedback: it returns as soon
// as a note has something new for it, with the inbox, and after its seconds with nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

const dir = filmProject();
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
  // nor by searching, by its id, or in a count that says something is open
  const searched = await run(agent, 'search', { kind: 'feedback', q: '第一条' });
  assert.ok(!JSON.stringify(searched).includes(a.id));
  for (const [name, input] of [
    ['get_example', { id: a.id }],
    ['lookup', { ref: `feedback:${a.id}` }],
    ['search', { ref: `feedback:${a.id}` }],
  ] as const)
    await assert.rejects(run(agent, name, input), /not found/, name);
  assert.ok((await run(person, 'lookup', { ref: `feedback:${a.id}` })).title.includes('第一条'));
  const open = async (ctx: typeof agent) => (await run(ctx, 'info', {})).compositions.find((c: any) => c.name === 'teaser').openNotes;
  assert.equal((await open(person)) - (await open(agent)), 2);
  // it hears only how many are kept, so it can tell the person they were not sent
  assert.equal((await run(agent, 'inbox', {})).kept, 2);
  assert.equal((await run(agent, 'wait_feedback', { seconds: 1 })).kept, 2);
  assert.equal((await run(person, 'inbox', { peek: true })).kept, undefined);
  // an agent cannot hold its own notes
  const own = await run(agent, 'add_note', { composition: 'teaser', t: 3, text: '查一下', held: true });
  assert.equal(own.held, undefined);

  const waiting = run(agent, 'wait_feedback', { seconds: 20 });
  await new Promise((ok) => setTimeout(ok, 300));
  assert.deepEqual((await run(person, 'hand_feedback', { composition: 'teaser' })).handed, 2);
  const got = await waiting;
  assert.deepEqual(got.notes.map((x: any) => x.id).sort(), [a.id, b.id].sort());
  assert.equal(got.kept, undefined);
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

test('a good or bad mark a person holds reaches no agent either', async () => {
  const e = await run(person, 'mark_example', { verdict: 'bad', scope: 'frame', composition: 'teaser', t: 1, note: '太挤了', held: true, still: false });
  assert.ok((await run(person, 'list_examples', {})).some((x: any) => x.id === e.id));
  for (const [name, input] of [
    ['list_examples', {}],
    ['list_notes', { composition: 'teaser' }],
    ['timeline', { composition: 'teaser' }],
    ['check_examples', {}],
    ['search', { kind: 'feedback', q: '太挤了' }],
    ['lint', { composition: 'teaser' }],
  ] as const)
    assert.ok(!JSON.stringify(await run(agent, name, input)).includes(e.id), name);
  await assert.rejects(run(agent, 'get_example', { id: e.id }), /not found/);
  await run(person, 'hand_feedback', { composition: 'teaser' });
  assert.ok((await run(agent, 'inbox', {})).notes.some((n: any) => n.id === e.id));
  // an agent holds nothing back from the person's other agents
  assert.equal(
    (await run(agent, 'mark_example', { verdict: 'good', scope: 'frame', composition: 'teaser', t: 1, note: 'ok', held: true, still: false })).held,
    undefined,
  );
});
