// A child spoken to in JSON lines always answers or says why not (agent/rpc-child.ts): Codex that ends while nothing
// waits on it, a request no answer comes to, the person's stop, and an answer that is an error.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ENGINES } from '../agent/engines.ts';
import { ANSWER, rpcChild } from '../agent/rpc-child.ts';

/** A node process that runs `body` with `say(m)` and every request it reads as `m`. */
const child = (body: string) =>
  spawn(
    process.execPath,
    [
      '-e',
      `const say=(m)=>process.stdout.write(JSON.stringify(m)+'\\n');require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);${body}})`,
    ],
    {
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );

test('an answer settles its request, an error answer fails it, and a message no request waits for goes to other', async () => {
  const seen: unknown[] = [];
  const rpc = rpcChild(child(`if(m.method==='bad')say({id:m.id,error:{message:'no'}});else{say({method:'note'});say({id:m.id,result:m.params})}`), 'Fake', {
    other: (m) => seen.push(m.method),
  });
  assert.deepEqual(await rpc.request('echo', { a: 1 }), { a: 1 });
  await assert.rejects(rpc.request('bad', {}), /Fake: no/);
  assert.deepEqual(seen, ['note']);
  rpc.close();
});

test('a request no answer comes to fails in time; one with no time waits until the stop', async () => {
  const rpc = rpcChild(child(''), 'Fake');
  await assert.rejects(rpc.request('slow', {}, { ms: 100 }), /Fake did not answer slow within/);
  const stop = new AbortController();
  const waiting = rpc.request('long', {}, { ms: 0, signal: stop.signal });
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(waiting, /stopped/);
  rpc.close();
});

test('a process that ends fails what waits and says why, with what it last wrote to stderr', async () => {
  const p = child(`process.stderr.write('bad login');process.exit(3)`);
  let err = '';
  p.stderr!.on('data', (d) => (err += d));
  const rpc = rpcChild(p, 'Fake', { stderr: () => err });
  await assert.rejects(rpc.request('x', {}), /Fake ended \(exit 3\)/);
  assert.match((await rpc.ended).message, /exit 3/);
  await assert.rejects(rpc.request('after', {}), /Fake ended/);
});

test('a process that cannot start fails its requests instead of throwing', async () => {
  const rpc = rpcChild(spawn('/no/such/moga-binary', [], { stdio: ['pipe', 'pipe', 'ignore'] }), 'Fake');
  await assert.rejects(rpc.request('x', {}), /Fake could not start/);
});

// A fake `codex`: a shell script that runs `script` with this node. Not `#!<node>` on the script itself: a node whose
// path has a space in it (or is too long for a #! line) cannot be named there, the exec fails, and the PATH search
// goes on to the person's real codex, which answers.
// Windows starts no shell script by a program's name, so there these three are left out: what they hold (a child that
// ends or never answers) is the same code on every system, and the tests above run it there.
const fakes = { timeout: 10_000, skip: process.platform === 'win32' && 'the fake codex is a shell script' };
const sh = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
function fakeCodex(script: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-codex-'));
  const js = path.join(dir, 'codex.cjs');
  fs.writeFileSync(js, script);
  const bin = path.join(dir, 'codex');
  fs.writeFileSync(bin, `#!/bin/sh\nexec ${sh(process.execPath)} ${sh(js)} "$@"\n`);
  fs.chmodSync(bin, 0o755);
  return dir;
}
// Only the fake and the system's own folders on PATH, so no real `codex` the person installed can answer instead.
const onPath = async <T>(dir: string, run: () => Promise<T>) => {
  const was = process.env.PATH;
  process.env.PATH = [dir, '/usr/bin', '/bin'].join(path.delimiter);
  try {
    return await run();
  } finally {
    process.env.PATH = was;
  }
};

test("Codex's model list fails, rather than waiting for ever, when codex ends before it answers", fakes, async () => {
  const dir = fakeCodex(`process.exit(1)`);
  await onPath(dir, () => assert.rejects(ENGINES.codex.catalog!(), /Codex ended/));
});

test('a Codex turn fails when codex ends mid-turn with no request waiting', fakes, async () => {
  // answers initialize, thread/start and turn/start, then ends before turn/completed
  const dir = fakeCodex(`
const say=(m)=>process.stdout.write(JSON.stringify(m)+'\\n');
require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.id===undefined)return;
if(m.method==='thread/start')say({id:m.id,result:{thread:{id:'t1'}}});
else if(m.method==='turn/start'){say({id:m.id,result:{turn:{id:'u1'}}});setTimeout(()=>{process.stderr.write('crashed');process.exit(2)},50)}
else say({id:m.id,result:{}})});`);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-turn-'));
  await onPath(dir, () =>
    assert.rejects(
      ENGINES.codex.turn({ system: '', prompt: 'hi', conversation: 'c', projectDir: repo, repo }, () => {}),
      /Codex ended \(exit 2\): crashed/,
    ),
  );
});

test('a Codex turn names each file its own edits wrote, a moved one by both names, before the turn is over', fakes, async () => {
  const item = { type: 'fileChange', id: 'i1', status: 'completed', changes: [{ path: 'a.tsx', kind: { type: 'update', move_path: 'b.tsx' }, diff: '' }] };
  const refused = { ...item, id: 'i2', status: 'declined', changes: [{ path: 'c.tsx', kind: { type: 'add' }, diff: '' }] };
  const dir = fakeCodex(`
const say=(m)=>process.stdout.write(JSON.stringify(m)+'\\n');
require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.id===undefined)return;
if(m.method==='thread/start')say({id:m.id,result:{thread:{id:'t1'}}});
else if(m.method==='turn/start'){say({id:m.id,result:{turn:{id:'u1'}}});
for(const item of ${JSON.stringify([item, refused])})say({method:'item/completed',params:{threadId:'t1',turnId:'u1',item}});
say({method:'turn/completed',params:{threadId:'t1',turn:{id:'u1',status:'completed'}}})}
else say({id:m.id,result:{}})});`);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-turn-'));
  const named: string[] = [];
  const wrote = async (f: string) => {
    await new Promise((r) => setTimeout(r, 30));
    named.push(f);
  };
  await onPath(dir, () => ENGINES.codex.turn({ system: '', prompt: 'hi', conversation: 'c', projectDir: repo, repo, wrote }, () => {}));
  assert.deepEqual(named, ['a.tsx', 'b.tsx']);
});

test('a Codex told of a broken composition only as its turn ends goes on with another turn', fakes, async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-turn-'));
  const film = path.join(repo, 'compositions', 'film.tsx');
  fs.mkdirSync(path.dirname(film));
  const item = { type: 'fileChange', id: 'i1', status: 'completed', changes: [{ path: film, kind: { type: 'add' }, diff: '' }] };
  const dir = fakeCodex(`
const fs=require('fs');const say=(m)=>process.stdout.write(JSON.stringify(m)+'\\n');let turns=0;
require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.id===undefined)return;
if(m.method==='thread/start')say({id:m.id,result:{thread:{id:'t1'}}});
else if(m.method==='turn/steer')say({id:m.id,error:{message:'no active turn'}});
else if(m.method==='turn/start'){const id='u'+(++turns);say({id:m.id,result:{turn:{id}}});
const item=${JSON.stringify(item)};
if(turns===1){say({method:'item/started',params:{item:{...item,status:'inProgress'}}});
setTimeout(()=>{fs.writeFileSync(${JSON.stringify(film)},'export default <Composition');say({method:'item/completed',params:{item}});
say({method:'turn/completed',params:{turn:{id,status:'completed'}}})},50)}
else{say({method:'item/completed',params:{item:{type:'agentMessage',text:'told: '+m.params.input[0].text}}});say({method:'turn/completed',params:{turn:{id,status:'completed'}}})}}
else say({id:m.id,result:{}})});`);
  const r = await onPath(dir, () => ENGINES.codex.turn({ system: '', prompt: 'hi', conversation: 'c', projectDir: repo, repo }, () => {}));
  assert.match(r.text, /^told: compositions\/film\.tsx would not read/);
  assert.equal(fs.existsSync(film), false);
  assert.deepEqual(r.tools, []);
});

test('a Codex that never answers its first request fails the turn in time', fakes, async () => {
  const dir = fakeCodex(`process.stdin.resume()`);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-turn-'));
  const was = ANSWER.ms;
  ANSWER.ms = 200;
  try {
    await onPath(dir, () =>
      assert.rejects(
        ENGINES.codex.turn({ system: '', prompt: 'hi', conversation: 'c', projectDir: repo, repo }, () => {}),
        /did not answer initialize/,
      ),
    );
  } finally {
    ANSWER.ms = was;
  }
});

test('a request made after the stop is not sent', async () => {
  const sent: string[] = [];
  const rpc = rpcChild(child(`say({method:'heard',params:m.method})`), 'Fake', { other: (m) => sent.push(m.params) });
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(rpc.request('late', {}, { signal: stop.signal }), /stopped/);
  // the child has started once it says what it heard, however long that takes on a busy computer
  const ping = new AbortController();
  const asked = assert.rejects(rpc.request('ping', {}, { ms: 0, signal: ping.signal }), /stopped/);
  while (!sent.length) await new Promise((r) => setTimeout(r, 10));
  ping.abort();
  await asked;
  assert.deepEqual(sent, ['ping']);
  rpc.close();
});
