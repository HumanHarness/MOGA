// An agent outside MOGA (any MCP client, the CLI) waits for a person's feedback with wait_feedback: it returns as soon
// as a note has something new for it, with the inbox, and after its seconds with nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const dir = tmpProject();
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
