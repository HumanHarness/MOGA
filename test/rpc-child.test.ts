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

// a fake `codex` on PATH: `app-server` runs the script given in FAKE_CODEX
function fakeCodex(script: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-codex-'));
  const bin = path.join(dir, 'codex');
  fs.writeFileSync(bin, `#!${process.execPath}\n${script}`);
  fs.chmodSync(bin, 0o755);
  return dir;
}
const onPath = async <T>(dir: string, run: () => Promise<T>) => {
  const was = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${was}`;
  try {
    return await run();
  } finally {
    process.env.PATH = was;
  }
};

test("Codex's model list fails, rather than waiting for ever, when codex ends before it answers", { timeout: 10_000 }, async () => {
  const dir = fakeCodex(`process.exit(1)`);
  await onPath(dir, () => assert.rejects(ENGINES.codex.catalog!(), /Codex ended/));
});

test('a Codex turn fails when codex ends mid-turn with no request waiting', { timeout: 10_000 }, async () => {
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

test('a Codex that never answers its first request fails the turn in time', { timeout: 10_000 }, async () => {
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
  await assert.rejects(rpc.request('ping', {}, { ms: 200 }), /did not answer ping/);
  assert.deepEqual(sent, ['ping']);
  rpc.close();
});
