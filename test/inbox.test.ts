// The feedback inbox: a person and agents review one project at once. Each note and reply says who wrote it (side,
// account, device, program), each reader keeps what they have read, inbox answers only what is new to the caller and
// whose move it is, and an agent's edit over MCP says when notes wait for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';
import { hubUrl } from '../ops/hub.ts';
import { withIds } from '../ops/inbox.ts';
import { applyAll, diff } from '../core/sync-patch.ts';
import { REPO, filmProject } from './helpers.ts';

// a MOGA home of its own, signed in as one person
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_HOME = home;
fs.writeFileSync(path.join(home, 'hub.json'), JSON.stringify({ hub: hubUrl(), token: 't', user: { id: 'u-ana', name: 'Ana' } }));

const dir = filmProject();
fs.mkdirSync(path.join(dir, 'components'));
fs.writeFileSync(
  path.join(dir, 'components/badge.tsx'),
  `export const params = { label: { type: 'string', default: 'New' } };

export default (
  <Composition id="badge" width={300} height={80} fps={30} duration={3}>
    <Text id="word" text={params.label} x={150} y={40} size={40} />
  </Composition>
);
`,
);
const ctx = createContext(dir);
const person: Context = { ...ctx, surface: 'http' };
const claude: Context = { ...ctx, surface: 'mcp', client: 'claude-code' };
const codex: Context = { ...ctx, surface: 'mcp', client: 'codex' };
const run = (c: Context, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);

let n: any;
test('a note says who wrote it: the side, the account, the device', async () => {
  n = await run(person, 'add_note', { composition: 'teaser', t: 9, element: 'logo', text: '结尾 logo 太小', mentions: ['component:../components/badge.tsx'] });
  assert.equal(n.by.kind, 'person');
  assert.deepEqual(n.by.user, { id: 'u-ana', name: 'Ana' });
  assert.ok(n.by.device.id && n.by.device.name);
  assert.equal(n.author, 'human');
});

test("a person's new note is in the agent's inbox once: reading it marks it read", async () => {
  const first = await run(claude, 'inbox');
  assert.equal(first.unread, 1);
  const [x] = first.notes;
  assert.equal(x.id, n.id);
  assert.equal(x.fresh, true);
  assert.equal(x.awaiting, 'agent');
  assert.equal(x.note.from, 'person');
  assert.match(x.note.who, /^Ana · /);
  assert.equal((await run(claude, 'inbox')).notes.length, 0, 'read: not news again');
  // its own note is never news to the person who wrote it
  assert.equal((await run(person, 'inbox')).notes.length, 0);
});

test('each agent keeps its own reads; peek leaves them unread', async () => {
  assert.equal((await run(codex, 'inbox', { peek: true })).unread, 1);
  assert.equal((await run(codex, 'inbox', { peek: true })).unread, 1);
  await run(codex, 'mark_read', { ids: [n.id] });
  assert.equal((await run(codex, 'inbox')).unread, 0);
});

test("the agent's answer is news to the person, and whose move it is follows the thread", async () => {
  await run(claude, 'note', { composition: 'teaser', id: n.id, text: '要放大到多少？' });
  const forPerson = await run(person, 'inbox');
  assert.equal(forPerson.unread, 1);
  const [x] = forPerson.notes;
  assert.equal(x.awaiting, 'person');
  assert.deepEqual(
    x.new.map((m: any) => [m.from, m.who, m.text]),
    [['agent', x.new[0].who, '要放大到多少？']],
  );
  assert.match(x.new[0].who, /^claude-code · /);
  // what the agent wrote is not news to itself
  assert.equal((await run(claude, 'inbox')).unread, 0);
});

test('the person writes while the agent works: its next edit over MCP says inbox: 1', async () => {
  const client = new Client({ name: 'claude-code', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { ...(process.env as Record<string, string>) },
    }),
  );
  try {
    const call = async (name: string, args: Record<string, unknown>) =>
      JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text);
    // the agent edits the file with its own tools, and its next call (lint) records it
    await call('lint', { composition: 'teaser', render: false });
    const file = path.join(dir, 'compositions/teaser.tsx');
    let n2 = 0;
    const edit = () => {
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/Tobs teaser!*/, `Tobs teaser${'!'.repeat(++n2)}`));
      return call('lint', { composition: 'teaser', render: false });
    };
    assert.equal((await edit()).inbox, undefined, 'nothing waits yet');
    await run(person, 'note', { composition: 'teaser', id: n.id, text: '200 左右' });
    assert.equal((await edit()).inbox, 1);
    const box = await call('inbox', {});
    assert.equal(box.notes[0].new[0].text, '200 左右');
    const component = await call('search', { ref: box.notes[0].mentions[0] });
    assert.equal(component.id, '../components/badge.tsx');
    assert.equal(component.detail.params.label.default, 'New');
    await client.callTool({ name: 'note', arguments: { composition: 'teaser', id: n.id, text: '放大到 200', resolve: true } });
    assert.equal((await edit()).inbox, undefined, 'read and answered');
  } finally {
    await client.close();
  }
});

test('a fix waits for the person; not fixed opens it again, and that is news to the agent', async () => {
  const [x] = await run(person, 'list_notes', { composition: 'teaser', unread: true });
  assert.equal(x.id, n.id);
  assert.equal(x.review, 'waiting');
  assert.equal(x.awaiting, 'person');
  await run(person, 'review_note', { composition: 'teaser', id: n.id, verdict: 'not_fixed', text: '还是小' });
  const box = await run(claude, 'inbox');
  assert.deepEqual(
    box.notes[0].new.map((m: any) => [m.status, m.text]),
    [['open', '还是小']],
  );
  assert.equal(box.notes[0].awaiting, 'agent');
});

test("an agent closes what an agent opened; a person's note it can only say is fixed", async () => {
  const q = await run(claude, 'note', { composition: 'teaser', t: 2, text: '标题用哪个字重？' });
  assert.equal(q.by.kind, 'agent');
  assert.equal(q.author, 'agent');
  const done = await run(claude, 'note', { composition: 'teaser', id: q.id, text: '用了 700', resolve: true });
  assert.equal(done.status, 'resolved');
  assert.equal(done.review, undefined);
});

test('every reply has an id, so two copies replying at once both land; old replies get the same id on every copy', async () => {
  const [x] = await run(person, 'list_notes', { composition: 'teaser', q: '还是小' });
  assert.equal(x.id, n.id);
  assert.ok(x.thread.every((r: any) => r.id));
  const old = [{ author: 'person' as const, text: 'a', at: '2026-01-01T00:00:00.000Z' }];
  assert.deepEqual(withIds(old), withIds(structuredClone(old)));
  assert.notEqual(withIds(old)[0]!.id, undefined);
});

test('search kind note finds notes by their replies, and filters the unread', async () => {
  const hits = await run(person, 'search', { kind: 'note', q: '放大' });
  assert.ok(hits.some((h: any) => h.id === n.id));
  await run(claude, 'note', { composition: 'teaser', id: n.id, text: '改成 240 了' });
  // the agent's reply, and the question the agent asked (and closed) earlier
  const unread = await run(person, 'search', { kind: 'note', filter: { unread: true } });
  assert.equal(unread.length, 2);
  assert.ok(unread.some((h: any) => h.id === n.id && h.unread === 1));
  await run(person, 'mark_read', { composition: 'teaser' });
  assert.equal((await run(person, 'search', { kind: 'note', filter: { unread: true } })).length, 0);
  await run(person, 'mark_read', { ids: [n.id], unread: true });
  assert.equal((await run(person, 'search', { kind: 'note', filter: { unread: true } })).length, 1);
});

test('the past inbox: every note with its whole thread, read or not, and reads are one file the library syncs', async () => {
  const past = await run(claude, 'inbox', { all: true, q: 'logo' });
  assert.equal(past.notes[0].id, n.id);
  assert.ok(past.notes[0].thread.length >= 5);
  const reads = JSON.parse(fs.readFileSync(path.join(dir, 'library', 'reads.json'), 'utf8'));
  assert.ok(reads['user:u-ana'], 'the person, by their account');
  assert.ok(reads['agent:claude-code'][n.id]);
  assert.ok(reads['agent:codex']);
});

test('two copies answering one note at once: live sync keeps both replies', () => {
  const file = 'library/examples/n1.json';
  const base = { id: 'n1', note: 'x', thread: withIds([{ author: 'person', text: 'old', at: '2026-01-01T00:00:00.000Z' }]) };
  const a = { ...base, thread: [...base.thread, { id: 'ra', author: 'person', text: 'from the iPad', at: '2026-01-02T00:00:00.000Z' }] };
  const b = { ...base, thread: [...base.thread, { id: 'rb', author: 'agent', text: 'from the agent', at: '2026-01-02T00:00:01.000Z' }] };
  // the room has applied A's change; B's, made from the same base, lands on top
  const room: Record<string, unknown> = { [file]: structuredClone(a) };
  applyAll(room, diff(file, base, b));
  assert.deepEqual(
    (room[file] as typeof a).thread.map((r) => r.text),
    ['old', 'from the iPad', 'from the agent'],
  );
});
