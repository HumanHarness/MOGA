// #1627. The real desktop tool process and a second stdio client on the same live copy.
// The Studio watcher handles local requests. Only RoomCore and the Studio window are in memory.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, after } from 'node:test';
import { mcpTools } from '../agent/engines.ts';
import { toolset } from '../agent/toolset.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { presenceHost } from '../ops/presence-agent.ts';
import { dropRemote, heardRemote, reportHere } from '../ops/presence.ts';
import { agentPresence, watchPresenceRequests } from '../ops/presence-view.ts';
import { head } from '../ops/history.ts';
import { REPO } from './helpers.ts';
import { edit, file, member, ready } from './collaboration-member.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, project } from './live-room.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-presence-'));
process.env.MOGA_HOME = home;
process.env.MOGA_ANALYTICS = '0';
after(() => fs.rmSync(home, { recursive: true, force: true }));

test('desktop chat and external MCP see changes and notes while presence stays in the Studio', async (t) => {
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
  assert.equal(builtIn.has('presence'),false);
  const tools = await external.list();
  assert.doesNotMatch(tools.find((f) => f.name === 'load_tools')!.description!, /presence/);
  for (const client of [chat, external]) {
    const read = async (name: string, input = {}) => {
      const r = await (client === chat ? client.call(name, input) : client.call('run', { name, input }));
      assert.ok(r.ok, r.text);
      return JSON.parse(r.text);
    };
    assert.equal((await client.call('run',{name:'presence',input:{}})).ok,false);
    const active=await agentPresence(b.dir,'chat-'+conversation,false);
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
    const found=await read('search',{kind:'note'});assert.equal((found.items??found)[0].text,'Keep the pause');
    assert.equal((await read('trail', { composition: 'main' })).notes[0].author, 'human');
  }
  assert.equal(head(b.ctx.project)?.id, base);
  assert.deepEqual(
    fs.readdirSync(channel).filter((x) => x.includes('.ask')),
    [],
  );
  watchPresenceRequests(b.dir, false);
  // Exercise the disconnected view in a fresh process with no local Studio participants.
  const local=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',`
    import {agentPresence} from './ops/presence-view.ts';
    console.log(JSON.stringify(await agentPresence(process.argv[1],process.argv[2],false)));
  `,b.dir,'chat-'+conversation],{cwd:REPO,encoding:'utf8'}));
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
