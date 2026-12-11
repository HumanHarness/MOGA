// Who is on a project on this computer (ops/presence.ts): one table of states, the server's timeouts, reports from
// other processes through out/presence/, and the agents' calls saying where they are (ops/presence-agent.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GONE_MS, IDLE_MS, PRESENCE, Presence, SILENT_MS, participants, readFiles, writeReport } from '../ops/presence.ts';
import { callStarts, whereOf } from '../ops/presence-agent.ts';
import { createContext } from '../ops/context.ts';

const agent = { id: 'mcp-s1', kind: 'agent' as const, name: 'Claude Code', client: 'claude-code' };
const states = (p: Presence) => p.list().map((x) => [x.id, x.state]);

test('a participant moves only through the table: looking, editing, back to looking, idle to here', () => {
  const p = new Presence();
  p.report({ ...agent, state: 'looking', where: { composition: 'main' } }, 0);
  p.report({ ...agent, state: 'editing', where: { composition: 'main', elements: ['title'] } }, 1000);
  assert.deepEqual(states(p), [['mcp-s1', 'editing']]);
  assert.deepEqual(p.list()[0]!.where, { composition: 'main', elements: ['title'] });
  p.report({ ...agent, state: 'looking' }, 2000);
  // still where it was: a report without where keeps it
  assert.deepEqual(p.list()[0]!.where, { composition: 'main', elements: ['title'] });
  p.report({ ...agent }, 2000 + IDLE_MS - 1);
  assert.equal(p.tick(2000 + IDLE_MS + 1), true);
  assert.deepEqual(states(p), [['mcp-s1', 'here']]);
  // every state the table names exists, and editing never goes straight to here: it answers first
  assert.ok(!PRESENCE.editing.includes('here'));
  const said: string[] = [];
  const q = new Presence((m) => said.push(m));
  q.report({ ...agent, state: 'editing' }, 0);
  assert.throws(() => q.report({ ...agent, state: 'here' }, 1));
  assert.match(said[0]!, /presence \(mcp-s1\): cannot go from editing to here/);
});

test('quiet for 30 s is away, mid-write too; a minute more and it is gone; heard again (not the same report read again), it is back', () => {
  const p = new Presence();
  p.report({ ...agent, state: 'editing' }, 0);
  p.tick(SILENT_MS - 1);
  assert.deepEqual(states(p), [['mcp-s1', 'editing']]);
  p.tick(SILENT_MS);
  assert.deepEqual(states(p), [['mcp-s1', 'away']]);
  // its file read again unchanged, as another file changed: still away
  p.report({ ...agent, state: 'editing' }, 0, 0);
  assert.deepEqual(states(p), [['mcp-s1', 'away']]);
  p.report({ ...agent }, SILENT_MS + 10);
  assert.deepEqual(states(p), [['mcp-s1', 'here']]);
  p.tick(SILENT_MS + 10 + SILENT_MS);
  p.tick(SILENT_MS + 10 + SILENT_MS + GONE_MS);
  assert.deepEqual(states(p), []);
  // and one that says it is leaving is gone at once
  p.report({ ...agent, state: 'looking' }, 0);
  p.report({ ...agent, gone: true }, 1);
  assert.deepEqual(states(p), []);
});

test('a heartbeat says the same state again without keeping a look from going idle', () => {
  const p = new Presence();
  p.report({ ...agent, state: 'looking' }, 0, 0);
  // the agent's file is written again by each heartbeat, with the state it said at 0
  p.report({ ...agent, state: 'looking' }, IDLE_MS, 0);
  p.tick(IDLE_MS + 1);
  assert.deepEqual(states(p), [['mcp-s1', 'here']]);
  p.report({ ...agent, state: 'looking' }, IDLE_MS + 2, 0);
  assert.deepEqual(states(p), [['mcp-s1', 'here']]);
  // a state said since counts
  p.report({ ...agent, state: 'editing' }, IDLE_MS + 3, IDLE_MS + 3);
  assert.deepEqual(states(p), [['mcp-s1', 'editing']]);
});

test('an agent in another process writes where it is under out/presence/; the server reads it, and its file going means it left', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-presence-'));
  writeReport(dir, { ...agent, state: 'editing', where: { composition: 'main', elements: ['a'] } });
  assert.deepEqual(
    participants(dir).map((x) => [x.name, x.state, x.where]),
    [['Claude Code', 'editing', { composition: 'main', elements: ['a'] }]],
  );
  writeReport(dir, { ...agent, gone: true });
  readFiles(dir);
  assert.deepEqual(participants(dir), []);
  // a file left by a process that was killed is cleared once it is old enough to have gone anyway
  fs.writeFileSync(
    path.join(dir, 'out', 'presence', 'mcp-old.json'),
    JSON.stringify({ ...agent, id: 'mcp-old', state: 'looking', at: Date.now() - SILENT_MS - GONE_MS, stateAt: 0 }),
  );
  readFiles(dir);
  assert.equal(fs.existsSync(path.join(dir, 'out', 'presence', 'mcp-old.json')), false);
});

test("an agent's call says where it is: editing at what it names while it runs, looking after; a person in the Studio says nothing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-presence-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'P' }));
  const ctx = { ...createContext(dir), surface: 'mcp' as const, client: 'claude-code', session: 'sX' };
  assert.deepEqual(whereOf('set_param', { composition: 'main', element: 'title', prop: 'x', value: 1 }), { composition: 'main', elements: ['title'] });
  // a moment the call names is where its playhead is
  assert.deepEqual(whereOf('look', { composition: 'main', t: 2.5 }), { composition: 'main', t: 2.5 });
  const end = callStarts(ctx, 'set_param', { composition: 'main', element: 'title' }, true);
  assert.deepEqual(
    participants(dir).map((x) => [x.id, x.name, x.state, x.where]),
    [['mcp-sX', 'Claude Code', 'editing', { composition: 'main', elements: ['title'] }]],
  );
  end();
  readFiles(dir);
  assert.deepEqual(
    participants(dir).map((x) => x.state),
    ['looking'],
  );
  // the Studio's own calls (over HTTP, no chat) are a person's: the window says where it is itself
  const studio = { ...createContext(dir), surface: 'http' as const };
  callStarts(studio, 'set_param', { composition: 'main', element: 'b' }, true)();
  readFiles(dir);
  assert.equal(participants(dir).length, 1);
  ctx.renderer.close();
  studio.renderer.close();
});

test('calls side by side: while one of its changes runs, an agent stays editing whatever its other calls do (formal/presence EditShown)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-presence-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'P' }));
  const ctx = { ...createContext(dir), surface: 'mcp' as const, client: 'claude-code', session: 'sP' };
  const state = () => (readFiles(dir), participants(dir).find((x) => x.id === 'mcp-sP')?.state);
  const a = callStarts(ctx, 'set_param', { composition: 'main', element: 'a' }, true);
  const b = callStarts(ctx, 'set_param', { composition: 'main', element: 'b' }, true);
  // a read beside them: still editing
  const read = callStarts(ctx, 'get_composition', { composition: 'main' }, false);
  assert.equal(state(), 'editing');
  read();
  assert.equal(state(), 'editing');
  // the first change answers while the second runs: still editing; the last one: looking
  a();
  assert.equal(state(), 'editing');
  b();
  assert.equal(state(), 'looking');
  ctx.renderer.close();
});
