// #1627. The real desktop tool process and a second stdio client on the same live copy.
// The Studio watcher handles local requests. Only RoomCore and the Studio window are in memory.
import { FORMAT } from '../core/format-version.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, after } from 'node:test';
import { desktopTools, mcpTools } from '../agent/engines.ts';
import { toolset } from '../agent/toolset.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { presenceHost } from '../ops/presence-agent.ts';
import { dropRemote, heardRemote, reportHere } from '../ops/presence.ts';
import { watchPresenceRequests } from '../ops/presence-view.ts';
import { checkpoint, checkpointLocked, commitsAfter, head, show } from '../ops/history.ts';
import { nameChanges } from '../ops/history-names.ts';
import { apiTurn } from '../agent/api-chat.ts';
import type { TurnInput } from '../agent/turn.ts';
import { comparisonsOf } from '../studio/features/call-touches.ts';
import { REPO } from './helpers.ts';
import { edit, file, member, ready } from './collaboration-member.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, project, virtualClock } from './live-room.ts';

virtualClock();

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-presence-'));
process.env.MOGA_HOME = home;
process.env.MOGA_ANALYTICS = '0';
after(() => fs.rmSync(home, { recursive: true, force: true }));

test('desktop chat and external MCP see a peer working, its project changes and notes, without private activity', async (t) => {
  const room = memoryRoom('owner', 100, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  const b = member(t, room, 'B');
  await ready(room, [a, b], 1);
  await edit(a, 100);
  await ready(room, [a, b], 2);
  await a.run('note', { composition: 'main', text: 'Keep the pause', t: 0.5 });
  await ready(room, [a, b], 3);
  const base = head(b.ctx.project)?.id;
  const hidden = {
    id: 'other',
    kind: 'agent' as const,
    name: 'private-title',
    state: 'looking' as const,
    where: { composition: '/private-files', elements: ['../private-key'] },
  };
  const channel = path.join(b.dir, 'out', 'presence');
  fs.mkdirSync(channel, { recursive: true });
  watchPresenceRequests(b.dir, true);
  t.after(() => watchPresenceRequests(b.dir, false));
  await b.run('presence_set', { id: 'private-window', name: 'private-person', state: 'looking', where: { composition: 'main', t: 0 } });
  heardRemote(
    b.dir,
    'private-device',
    [
      hidden,
      {
        id: 'private-id',
        kind: 'agent',
        name: 'private-title',
        chat: 'private-chat',
        state: 'editing',
        where: { composition: 'main', elements: ['layer/bar'] },
      },
    ],
    'private-computer',
  );
  const conversation = b.ctx.chats.create('api', 'main').id;
  const input = { repo: REPO, projectDir: b.dir, conversation, system: '', prompt: '' };
  const chat = mcpTools({ ...input, turn: 'm1' });
  const external = mcpTools(input);
  t.after(() => {
    chat.close();
    external.close();
  });
  const builtIn = toolset(await chat.list());
  assert.doesNotMatch(builtIn.functions().find((f) => f.function.name === 'load_tools')!.function.description!, /presence/);
  assert.equal(builtIn.has('presence'), false);
  const tools = await external.list();
  assert.doesNotMatch(tools.find((f) => f.name === 'load_tools')!.description!, /presence/);
  for (const client of [chat, external]) {
    const read = async (name: string, input = {}) => {
      const r = await (client === chat ? client.call(name, input) : client.call('run', { name, input }));
      assert.ok(r.ok, r.text);
      return JSON.parse(r.text);
    };
    assert.equal((await client.call('run', { name: 'presence', input: {} })).ok, false);
    const active = await read('search', { kind: 'participant' });
    assert.equal(active.scope, 'studio');
    assert.doesNotMatch(JSON.stringify(active), /private-/);
    assert.ok(!JSON.stringify(active).includes(conversation));
    assert.ok(active.participants.some((p: { kind: string; where?: { t: number } }) => p.kind === 'person' && p.where?.t === 0));
    assert.ok(
      active.participants.some((p: { state: string; where?: { elements: string[] } }) => p.state === 'editing' && p.where?.elements?.[0] === 'layer/bar'),
    );
    for (const op of ['presence_set', 'get_chat']) {
      const r = await client.call('run', { name: op, input: {} });
      assert.equal(r.ok, false, op);
      assert.match(r.text, /the person's/);
    }
    const [c] = await read('history', { composition: 'main' });
    assert.ok(c.synced);
    assert.equal(c.author.kind, 'person');
    assert.equal(c.id, (await read('history', { path: file }))[0].id);
    assert.equal(c.id, (await read('history', { composition: 'main', element: 'layer/bar' }))[0].id);
    assert.deepEqual(await read('history', { composition: 'main', element: 'missing' }), []);
    const fields = (await read('history', { commit: c.id })).units[0].fields;
    assert.deepEqual(
      fields.map((f: { before: string; after: string }) => [f.before, f.after]),
      [['{0}', '{100}']],
    );
    assert.match(await read('history', { commit: c.id, path: file }), /x=\{100\}/);
    const found = await read('search', { kind: 'note' });
    assert.equal((found.items ?? found)[0].text, 'Keep the pause');
    assert.equal((await read('trail', { composition: 'main' })).notes[0].author, 'human');
  }
  assert.equal(head(b.ctx.project)?.id, base);
  assert.deepEqual(
    fs.readdirSync(channel).filter((x) => x.includes('.ask')),
    [],
  );
  watchPresenceRequests(b.dir, false);
  const local = JSON.parse((await chat.call('search', { kind: 'participant' })).text);
  assert.equal(local.scope, 'local-agents');
  assert.deepEqual(
    local.participants.map((p: { kind: string }) => p.kind),
    ['agent'],
  );
});

schedules('Agent reads never revive a departed participant or disclose another project (formal/presence Remote)', async (_, random, t) => {
  presenceHost();
  const dir = project({ 'moga.json': { name: 'One' } });
  const other = project({ 'moga.json': { name: 'Another' } });
  t.after(() => {
    for (const folder of [dir, other]) fs.rmSync(folder, { recursive: true, force: true });
  });
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  reportHere(other, { id: 'other', kind: 'person', name: 'Someone' });
  const active = new Set<string>();
  for (let n = 0; n < 32; n++) {
    const id = 'device-' + Math.floor(random() * 4);
    const action = random();
    if (action < 0.15) {
      dropRemote(dir);
      active.clear();
    } else if (action < 0.45) {
      heardRemote(dir, id, []);
      active.delete(id);
    } else {
      heardRemote(dir, id, [{ id: 'x', kind: 'agent', name: 'Private', state: 'editing', where: { composition: id } }]);
      active.add(id);
    }
    const view = await registry.run('presence', {}, { ...ctx, surface: 'mcp', session: 'mine' });
    assert.deepEqual(view, { scope: 'studio', participants: [...active].map((composition) => ({ kind: 'agent', state: 'editing', where: { composition } })) });
  }
});

// #2043. A built-in Chat turn writes its directions with its own file tools: the turn's files are settled once, as the
// turn's commit, when it pins them in a comparison. Branches the person made on the command line are found with search.
test('a chat turn pins the directions it wrote, finds the person’s branches and replays both from the saved call', async (t) => {
  const src = (id: string, x: number) =>
    `export default (\n  <Composition id="${id}" width={640} height={360} fps={30} duration={2}>\n    <Rect id="bar" x={${x}} y={0} w={60} h={60} />\n  </Composition>\n);\n`;
  const dir = project({ 'moga.json': { name: 'Turn pins', format: FORMAT }, 'compositions/main.tsx': src('main', 0) });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const p = ctx.project;
  const base = checkpoint(p);
  const conversation = ctx.chats.create('api', 'main', 'private-title').id;
  const chat = mcpTools({ repo: REPO, projectDir: dir, conversation, turn: 'm1', system: '', prompt: '' });
  t.after(() => chat.close());
  await chat.list();
  const call = async (name: string, input: object) => {
    const r = await chat.call(name, input);
    assert.ok(r.ok, r.text);
    return JSON.parse(r.text);
  };

  // three directions written with the turn's own file tools, then pinned in the same turn
  const directions = ['dir-a', 'dir-b', 'dir-c'];
  for (const [k, n] of directions.entries()) fs.writeFileSync(path.join(dir, `compositions/${n}.tsx`), src(n, 100 * (k + 1)));
  const input = { compare: directions.map((composition) => ({ composition })), t: 0.5 };
  // each file its own tools wrote is the turn's as it writes it (TurnInput.wrote)
  const author = { kind: 'agent' as const, surface: 'mcp' as const, by: { chat: conversation, message: 'm1' } };
  await nameChanges(
    p,
    author,
    directions.map((n) => `compositions/${n}.tsx`),
  );
  const linked = await call('link', input);
  const made = commitsAfter(p, base);
  assert.equal(made.length, 1, 'the turn’s files are one commit');
  const [turn] = made;
  assert.deepEqual(turn!.author.by, { chat: conversation, message: 'm1' });
  assert.equal(turn!.op, 'files');
  assert.deepEqual(
    turn!.changes.map((c) => c.path).sort(),
    directions.map((n) => `compositions/${n}.tsx`),
  );
  assert.deepEqual(
    linked.compare,
    directions.map((composition) => ({ composition, version: turn!.id })),
  );
  // the turn's end finds nothing more
  assert.equal(await checkpointLocked(p), turn!.id);
  assert.equal(commitsAfter(p, base).length, 1);
  // the saved call reopens those versions, even after a later edit
  const saved = comparisonsOf([{ name: 'link', input, ok: true, result: linked }]);
  assert.deepEqual(saved, [{ compare: linked.compare, t: 0.5 }]);
  fs.writeFileSync(path.join(dir, 'compositions/dir-a.tsx'), src('dir-a', 999));
  assert.match(String(show(p, saved[0]!.compare[0]!.version, 'compositions/dir-a.tsx')), /x=\{100\}/);

  // the person forks and edits two branches on the command line; the agent finds them read-only and pins their heads
  const cli = { ...ctx, surface: 'cli' as const };
  const heads: Record<string, string> = {};
  for (const [branch, x] of [
    ['Warm', 40],
    ['Cool', 80],
  ] as const) {
    await registry.run('fork_branch', { branch, base }, cli);
    const set = (await registry.run(
      'set_branch_attr',
      { branch, expected: base, path: 'compositions/main.tsx', element: 'bar', attr: 'x', value: `{${x}}` },
      cli,
    )) as { head: string };
    heads[branch] = set.head;
  }
  const found = await call('search', { kind: 'branch' });
  assert.deepEqual(found, {
    items: ['Cool', 'Warm'].map((branch) => ({ kind: 'branch', branch, base, head: heads[branch], paths: ['compositions/main.tsx'] })),
    total: 2,
  });
  assert.deepEqual(await call('search', { kind: 'branch', composition: 'main' }), found);
  assert.deepEqual(await call('search', { kind: 'branch', composition: 'dir-a' }), { items: [], total: 0 });
  assert.ok(!JSON.stringify(found).includes(dir) && !JSON.stringify(found).includes('private-title'));
  const r = await chat.call('search', { kind: ['branch', 'composition'] });
  assert.equal(r.ok, false);
  for (const op of ['fork_branch', 'set_branch_attr', 'read_branch', 'adopt_branch', 'list_branches']) {
    const refused = await chat.call('run', { name: op, input: {} });
    assert.equal(refused.ok, false, op);
    assert.match(refused.text, op === 'list_branches' ? /use search kind branch/ : /the person's/);
  }
  const branchInput = { compare: ['Warm', 'Cool'].map((branch) => ({ composition: 'main', branch })) };
  const pinned = await call('link', branchInput);
  const want = ['Warm', 'Cool'].map((branch) => ({ composition: 'main', version: heads[branch], branch }));
  assert.deepEqual(pinned.compare, want);
  assert.deepEqual(comparisonsOf([{ name: 'run', input: { name: 'link', input: branchInput }, ok: true, result: pinned }]), [{ compare: want }]);
  // a call saved before link answered its pins still offers no approximation
  assert.deepEqual(comparisonsOf([{ name: 'link', input: branchInput, ok: true }]), []);
  assert.equal(commitsAfter(p, base).length, 2, 'only the later file edit, settled by the branch link');
});

// An assignment's tools put its report_to_orchestrator before the desktop source (desktopTools): the refusal still
// comes from MOGA's MCP server, which names an operation it does not list.
for (const assignment of [false, true])
  test(`a chat model naming the person’s operation hears it is the person’s, as an outside client does${assignment ? ' (an assignment)' : ''}`, async (t) => {
    const dir = project({ 'moga.json': { name: 'Refusal', format: FORMAT } });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const ctx = createContext(dir);
    t.after(() => ctx.renderer.close());
    const lead = ctx.chats.create('api', 'main');
    const c = assignment ? ctx.chats.create('api', 'main', 'assignment', { parent: lead.id }) : lead;
    const conversation = c.id;
    const input = { repo: REPO, projectDir: dir, conversation, turn: 'm2', system: '', prompt: '' };
    const chat = assignment ? desktopTools({ ...input, tools: ctx.chats.assign.reportTools(c) }) : mcpTools(input);
    t.after(() => chat.close());
    const requests: [string, unknown][] = [
      ['run', { name: 'fork_branch', input: { branch: 'Warm', base: 'x' } }],
      ['load_tools', { names: ['adopt_branch', 'nope'] }],
    ];
    const answers: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      const { messages } = JSON.parse(String(init.body));
      const k = answers.length;
      answers.push(String(messages.at(-1).content));
      const req = requests[k];
      return Response.json({
        choices: [
          {
            message: req
              ? {
                  role: 'assistant',
                  content: null,
                  tool_calls: [{ id: 't' + k, type: 'function', function: { name: req[0], arguments: JSON.stringify(req[1]) } }],
                }
              : { role: 'assistant', content: 'done' },
          },
        ],
      });
    });
    await apiTurn(
      { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
      chat,
      {
        system: 's',
        prompt: 'p',
        conversation,
        projectDir: dir,
        repo: REPO,
      } as TurnInput,
      () => {},
    );
    assert.match(answers[1]!, /fork_branch is the person's/);
    assert.doesNotMatch(answers[1]!, /no such operation/);
    assert.match(answers[2]!, /adopt_branch is the person's/);
    assert.match(answers[2]!, /no such operation: nope/);
  });

schedules('a chat turn’s pins show what it wrote, whatever another writer does meanwhile (formal/agent TurnPin)', async (_, random, t) => {
  const src = (id: string, x: number) =>
    `export default (\n  <Composition id="${id}" width={640} height={360} fps={30} duration={2}>\n    <Rect id="bar" x={${x}} y={0} w={60} h={60} />\n  </Composition>\n);\n`;
  const names = ['a', 'b'];
  const dir = project({
    'moga.json': { name: 'Turn schedule', format: FORMAT },
    ...Object.fromEntries(names.map((n) => [`compositions/${n}.tsx`, src(n, 0)])),
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const p = ctx.project;
  const base = checkpoint(p);
  const conversation = ctx.chats.create('api', 'a').id;
  const chat = mcpTools({ repo: REPO, projectDir: dir, conversation, turn: 'm1', system: '', prompt: '' });
  t.after(() => chat.close());
  await chat.list();
  const pins: { composition: string; version: string; text: string }[] = [];
  let n = 0;
  for (let step = 0; step < 16; step++) {
    const r = random();
    const which = names[Math.floor(random() * 65536) % names.length]!;
    const rel = `compositions/${which}.tsx`;
    if (r < 0.45) fs.writeFileSync(path.join(dir, rel), src(which, ++n));
    else if (r < 0.7) await registry.run('set_tsx_attr', { path: rel, element: 'bar', attr: 'y', value: `{${++n}}` }, { ...ctx, surface: 'cli' });
    else {
      // a comparison of both, in either order, each pinned at what is on disk now
      const order = which === 'a' ? names : [...names].reverse();
      const texts = Object.fromEntries(order.map((x) => [x, fs.readFileSync(path.join(dir, `compositions/${x}.tsx`), 'utf8')]));
      const linked = await chat.call('link', { compare: order.map((composition) => ({ composition })) });
      assert.ok(linked.ok, linked.text);
      for (const s of JSON.parse(linked.text).compare as { composition: string; version: string }[]) pins.push({ ...s, text: texts[s.composition]! });
    }
  }
  // the turn's end
  const end = await checkpointLocked(p);
  assert.equal(await checkpointLocked(p), end, 'nothing left after the turn’s end');
  for (const c of commitsAfter(p, base)) assert.ok(c.changes.length > 0, `commit ${c.id} (${c.op}) records a change`);
  for (const pin of pins) assert.equal(show(p, pin.version, `compositions/${pin.composition}.tsx`), pin.text);
});

// #2051. Whether the person's edits reached the cloud is read by built-in Chat and an outside MCP client alike, through
// sync_state: one word, the files it names relative to the project, a code for an error and the next step, never device
// names, error text or absolute paths; and never synced while a change waits to go or waits for the room's answer.
test('built-in Chat and external MCP read sync_state, redacted, and it never says synced before the room confirmed', async (t) => {
  const dir = project({ 'moga.json': { name: 'Sync state' } });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const conversation = ctx.chats.create('api', 'main').id;
  const input = { repo: REPO, projectDir: dir, conversation, system: '', prompt: '' };
  const chat = mcpTools({ ...input, turn: 'm1' });
  const external = mcpTools(input);
  t.after(() => (chat.close(), external.close()));
  assert.ok(toolset(await chat.list()).has('sync_state'), 'built-in Chat has it');
  assert.ok((await external.list()).find((f) => f.name === 'load_tools')!.description!.includes('sync_state'), 'outside MCP finds it');
  for (const client of [chat, external]) {
    const r = await client.call('run', { name: 'sync_state', input: {} });
    assert.ok(r.ok, r.text);
    const s = JSON.parse(r.text);
    assert.ok(['local', 'signed-out'].includes(s.state), s.state);
    assert.equal(typeof s.next, 'string');
    assert.ok(!r.text.includes(dir), 'no absolute path');
  }
  const { syncOverview } = await import('../ops/sync-state.ts');
  const live = { room: 'pj-secret-room', state: 'live' as const, rev: 7 };
  const status = (liveSync: object) =>
    ({ auto: false, signedIn: true, project: 'pj-secret-room', snapshot: null, last: null, syncing: false, liveSync }) as never;
  const review = syncOverview(status({ ...live, fenced: [{ dir: '.moga/fenced/a', review: ['compositions/main.tsx'] }] }));
  assert.equal(review.state, 'review');
  assert.deepEqual(review.review, ['.moga/fenced/a/compositions/main.tsx']);
  const told = syncOverview(
    status({
      ...live,
      state: 'error',
      error: 'this project is not yours',
      code: 'sync/access_ended',
      over: { n: 2, by: ['Ada’s MacBook'], mine: false },
      incoming: { 'media/a.mp4': { done: 1, total: 2, name: 'Ada’s MacBook' } },
      aside: [{ rev: 3, dir: path.join(dir, '.moga/dropped/3'), files: ['compositions/main.tsx'] }],
      fenced: [{ ask: 'a', chat: 'c', files: [], dir: path.join(dir, '.moga/fenced') }],
      dropped: 1,
      undoSkipped: [{ file: 'compositions/main.tsx', at: 'layer/bar', rev: 6 }],
    }),
  );
  const text = JSON.stringify(told);
  for (const secret of ['MacBook', 'not yours', dir, 'pj-secret-room']) assert.ok(!text.includes(secret), secret);
  assert.equal(told.state, 'error');
  assert.equal(told.error, 'sync/access_ended');
  assert.match(told.next, /owner/);
  assert.deepEqual(told.overwritten, { n: 2, mine: false });
  assert.deepEqual(told.moving.down, ['media/a.mp4']);
  // an undo the room skipped (another device changed the value since) is said apart from an edit with no place left
  assert.equal(told.dropped, 1);
  assert.deepEqual(told.undoSkipped, [{ file: 'compositions/main.tsx', at: 'layer/bar' }]);
  const skipped = syncOverview(status({ ...live, undoSkipped: [{ file: 'moga.json', at: '/title', rev: 6 }] }));
  assert.equal(skipped.state, 'synced');
  assert.equal(skipped.dropped, undefined);
  assert.match(skipped.next, /version history/, 'it says where the value the undo meant to bring back is');
  // listed for the session on every read, so it says so: an agent reading it again is not told of a new one
  assert.match(skipped.next, /^The room has every change made here\..*since this copy started.*nothing is waiting/i);
  // a change sent with no answer, then one saved and not sent: neither is synced
  assert.equal(syncOverview(status({ ...live, unconfirmed: ['compositions/main.tsx'] })).state, 'unconfirmed');
  assert.deepEqual(syncOverview(status({ ...live, pending: ['moga.json'] })).pending, ['moga.json']);
  assert.equal(syncOverview(status({ ...live, pending: ['moga.json'] })).state, 'pending');
  assert.equal(syncOverview(status(live)).state, 'synced');
  // media held for the project's key (an end-to-end encrypted project, this device without it): not something that goes
  // by itself, so it says so and what unlocks it, before pending
  const locked = syncOverview(status({ ...live, pending: ['media/a.mp4', 'moga.json'], locked: ['media/a.mp4'] }));
  assert.equal(locked.state, 'locked');
  assert.deepEqual(locked.locked, ['media/a.mp4']);
  assert.deepEqual(locked.pending, ['moga.json'], 'a locked file is said once, as locked');
  assert.match(locked.next, /e2ee_unlock/);
  assert.equal(syncOverview(status({ ...live, unconfirmed: ['moga.json'], locked: ['media/a.mp4'] })).state, 'locked');
  assert.deepEqual(syncOverview(status(live)).locked, []);
  const odd = syncOverview(status({ ...live, state: 'error', error: 'odd', pending: ['moga.json'] }));
  assert.equal(odd.error, 'other');
  assert.match(odd.next, /cloud panel/, 'an error with no code: the person reads what stopped it in the cloud panel');
  assert.deepEqual(odd.pending, ['moga.json'], 'a refused change is still named as waiting');
});
