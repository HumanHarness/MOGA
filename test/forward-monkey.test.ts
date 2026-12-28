// Agents work through `moga mcp` while their serve is killed under them (docs/decisions/shared-serve.md#loss), walked at
// random from a seed with real processes: SEED=7 STEPS=100 node scripts/tests.ts fast test/forward-monkey.test.ts
//
// Two agents on one project send edits, notes (which the history does not keep) and reads, one or several at once; the serve dies at a random moment, or in the
// middle of a random write (kill-at-write.ts), or hands over to a newer MOGA, at times with a conversation of its own
// still answering, whose agent's calls it goes on to take. No connection is opened again by the test: only mcp/forward.ts does.
// - every call is answered, once, and none with a lost connection;
// - an edit that was answered is in the project once, and in the history once, and a note is there once, however often
//   each was sent;
// - nothing half made stays: what the files hold is what the history's last version says, and nobody else changed them.
// formal/shared-serve/Serve.tla has the same for every order of a few steps; here the files and the processes are real.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { after, test } from 'node:test';
import { parseServe } from '../core/serve-info.ts';
import { notesOf } from '../ops/feedback.ts';
import { checkpointLocked, commits } from '../ops/history.ts';
import { Project } from '../ops/project.ts';
import { idOf } from '../ops/projects.ts';
import { askServe } from '../ops/shared-serve.ts';
import { REPO, tmpProject } from './helpers.ts';
import { seeded } from './large-project.ts';

const SEED = Number(process.env.SEED ?? 2575);
const STEPS = Number(process.env.STEPS ?? 8);
const HOME = process.env.MOGA_HOME!;
const ARMED = path.join(os.tmpdir(), 'kill-at');

const serve = () => {
  try {
    return parseServe(fs.readFileSync(path.join(HOME, 'serve', 'serve.json'), 'utf8'));
  } catch {
    return null;
  }
};
const started: ChildProcess[] = [];
after(() => started.forEach((c) => c.kill()));

type Answer = { result?: { isError?: boolean; content: { text?: string }[] }; error?: { message: string } };

// a Codex whose turn lasts until the test ends it: it writes down how it was told to start `moga mcp`
const BIN = fs.mkdtempSync(path.join(os.tmpdir(), 'bin-'));
const TURN = path.join(BIN, 'turn');
fs.writeFileSync(
  path.join(BIN, 'codex'),
  `#!${process.execPath}
const fs = require('node:fs');
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method } = JSON.parse(line);
  if (id === undefined || !method) return;
  say({ id, result: { thread: { id: 'thread' }, turn: { id: 'turn' } } });
  if (method !== 'turn/start') return;
  const args = process.argv.find((a) => a.startsWith('mcp_servers.moga.args='));
  fs.writeFileSync(${JSON.stringify(TURN)} + '.new', args.slice(args.indexOf('=') + 1));
  fs.renameSync(${JSON.stringify(TURN)} + '.new', ${JSON.stringify(TURN)});
  const wait = setInterval(() => {
    if (fs.existsSync(${JSON.stringify(TURN)})) return;
    clearInterval(wait);
    say({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
  }, 20);
});
`,
  { mode: 0o755 },
);

/** Has a conversation in the project answer: what its agent starts `moga mcp` with. */
async function turn(dir: string): Promise<string[]> {
  const op = async (name: string, input: object) => {
    const r = await askServe('POST', `${serve()!.url}/p/${idOf(dir)}/api/ops/${name}`, input);
    return (JSON.parse(r.text) as { result: { id: string } }).result;
  };
  const chat = await op('new_chat', { engine: 'codex' });
  await op('chat_send', { chat: chat.id, text: 'go on', background: true });
  while (!fs.existsSync(TURN)) await new Promise((r) => setTimeout(r, 20));
  return JSON.parse(fs.readFileSync(TURN, 'utf8')) as string[];
}
const endTurn = () => fs.rmSync(TURN);

/** An agent, speaking to its `moga mcp` line by line as its harness does. */
function agent(dir: string, args = [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir]) {
  const child = spawn(process.execPath, args, {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...process.env,
      PATH: `${BIN}${path.delimiter}${process.env.PATH}`,
      MOGA_KILL_AT: ARMED,
      NODE_OPTIONS: `--import ${path.join(REPO, 'test/kill-at-write.ts')}`,
    },
  });
  started.push(child);
  const waits = new Map<number, (a: Answer) => void>();
  let n = 0;
  readline.createInterface({ input: child.stdout! }).on('line', (line) => {
    const m = JSON.parse(line) as Answer & { id?: number };
    if (m.id === undefined) return;
    const done = waits.get(m.id);
    assert.ok(done, `an answer nobody waits for: ${line}`);
    waits.delete(m.id);
    done(m);
  });
  const say = (m: object) => child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  const ask = (method: string, params: object) =>
    new Promise<Answer>((ok) => {
      waits.set(++n, ok);
      say({ id: n, method, params });
    });
  return {
    end: () => child.stdin!.end(),
    begin: async () => {
      await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'monkey', version: '1' } });
      say({ method: 'notifications/initialized' });
    },
    call: async (name: string, args: object) => {
      const a = await ask('tools/call', { name, arguments: args });
      assert.ok(a.result, `${name}: ${a.error?.message}`);
      return { failed: !!a.result.isError, text: a.result.content.map((c) => c.text ?? '').join('') };
    },
  };
}

test('no edit is lost or made twice, whenever the serve dies', { timeout: 300_000 }, async (t) => {
  const random = seeded(SEED);
  const pick = <T>(of: readonly T[]) => of[Math.floor(random() * of.length)]!;
  const dir = tmpProject();
  const composition = 'teaser';
  const agents = [agent(dir), agent(dir)];
  await Promise.all(agents.map((a) => a.begin()));
  await agents[0]!.call('note', { composition, t: 0, text: 'first' });
  const from = commits(new Project(dir)).length;

  const notes: string[] = [];
  // each cuts the first piece of what the last one left, so one after another they all can be made
  let cuts = 0;
  let turns = 0;
  const pids = new Set([serve()!.pid]);
  let last = 'none';
  for (let i = 0; i < STEPS; i++) {
    const calls = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, k) => {
      const a = pick(agents);
      if (random() < 0.25) return a.call('search', { kind: 'note', composition });
      const text = `note ${i}.${k}`;
      notes.push(text);
      return a.call('note', { composition, t: i / 10, text });
    });
    if (cuts < 25 && random() < 0.7) calls.push(pick(agents).call('split_element', { composition, element: 'intro', at: `${28 - cuts++}f` }));
    const how = pick(['write', 'write', 'moment', 'handover', 'none']);
    // a conversation of MOGA's own is answering when it is asked to hand over
    const own = how === 'handover' && random() < 0.5 ? agent(dir, await turn(dir)) : null;
    last = `SEED=${SEED} step ${i}: ${calls.length} calls, ends by ${how}`;
    if (how === 'write') fs.writeFileSync(ARMED, String(Math.floor(random() * 24)));
    // it does what it was asked, takes nothing more and goes; the agents' next serve is this version again
    if (how === 'handover') await askServe('POST', `${serve()?.url}/api/serve/handover`, { version: '999.0.0' }).catch(() => null);
    if (own) {
      await own.begin();
      for (let k = 0; k < 2; k++) {
        const text = `note ${i} of the turn ${k}`;
        notes.push(text);
        const r: { failed: boolean; text: string } = await own.call('note', { composition, t: i / 10, text });
        assert.ok(!r.failed, `${last}, in a turn: ${r.text}`);
      }
      own.end();
      endTurn();
      turns++;
    }
    if (how === 'moment') {
      await new Promise((r) => setTimeout(r, random() * 60));
      const at = serve();
      try {
        if (at) process.kill(at.pid, 'SIGKILL');
      } catch {
        // it was gone, and its file is still there
      }
    }
    for (const r of await Promise.all(calls)) assert.ok(!r.failed, `${last}: ${r.text}`);
    fs.rmSync(ARMED, { force: true });

    const p = new Project(dir);
    const there = notesOf(p, composition).map((x) => x.text);
    for (const n of notes) assert.equal(there.filter((x) => x === n).length, 1, `${last}: ${n}`);
    const made = commits(p).slice(from);
    assert.deepEqual(
      made.map((c) => c.op),
      Array(cuts).fill('split_element'),
      `${last}: one version for each edit`,
    );
    assert.equal(new Set(made.map((c) => c.call)).size, made.length, last);
    assert.equal(await checkpointLocked(p), made.at(-1)?.id ?? commits(p).at(-1)!.id, `${last}: the files are the last version's`);
    const at = serve();
    if (at) pids.add(at.pid);
  }
  t.diagnostic(`${cuts} edits, ${notes.length} notes, ${turns} turns, ${pids.size} serves`);
  assert.ok(pids.size > 2, 'the serve was killed');
});

test('a conversation that is answering when a newer MOGA asks for its place works to its end', { timeout: 120_000 }, async () => {
  const dir = tmpProject();
  const outside = agent(dir);
  await outside.begin();
  await outside.call('list_compositions', {});
  const args = await turn(dir);
  const old = serve()!;
  const own = agent(dir, args);
  await own.begin();
  await own.call('list_compositions', {});
  assert.equal((await askServe('POST', `${old.url}/api/serve/handover`, { version: '999.0.0' })).status, 200);

  let served = 0;
  const waits = outside.call('note', { composition: 'teaser', t: 0, text: 'outside' }).then(() => (served = serve()!.pid));
  // the connection it has, and one it makes only now
  const later = agent(dir, args);
  await later.begin();
  for (const a of [own, later]) {
    // a few frames: the older MOGA goes only once they are drawn, and the call from outside waits a minute for the next
    const texts = [
      await a.call('note', { composition: 'teaser', t: 0, text: 'its own' }),
      await a.call('render', { composition: 'teaser', to: 0.1, background: true }),
    ];
    for (const r of texts) assert.ok(!r.failed, r.text);
  }
  assert.equal(served, 0, 'an agent from outside goes to the next serve');
  assert.equal(serve()!.pid, old.pid);
  own.end();
  later.end();
  endTurn();
  await waits;
  assert.notEqual(served, old.pid);
});
