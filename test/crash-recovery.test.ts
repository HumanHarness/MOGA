// What a desktop project looks like after its process ends, or its disk fills, part way through a change (#2046). A
// change writes the file beside its place and renames it in (ops/write-atomic.ts; assets, compositions in JSON and
// locales are written in place, ops/project.ts writeJSON), puts the new bodies in history's store (fsync'd), appends
// the commit (fdatasync'd) and lets go of the project's lock. Each case runs one operation in a child process with one
// file system call made to fail (test/fault-fs.ts: SIGKILL, ENOSPC or EIO, with the bytes a cut write leaves), then
// starts a process on the project again (test/crash-child.ts look) and checks what a person and a sync copy find.
//
// What this proves: a process ending (SIGKILL) and a full or failing disk at each step. A power cut is only
// approximated (the last case: the bytes that were never fsync'd are dropped); a real power cut is not tested.
// Cases marked todo are the gaps #2046 found: they state the behaviour wanted and fail today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { LiveSync } from '../ops/live-sync.ts';
import { memoryRoom, project, settle } from './live-room.ts';

const repo = path.resolve(import.meta.dirname, '..');
const C = 'compositions/c.tsx';
const SOURCE = `export default (
  <Composition id="c" width={1920} height={1080} fps={30} duration={2}>
    <Text id="t" text="a" />
  </Composition>
);
`;

type Look = {
  left: string[];
  commits: { op: string; author: string; files: string[] }[];
  lockHeld: boolean;
  undo: { undo: { id: string | null; op: string } | null } | undefined;
  ms: number;
};
type Answer = { ok: boolean; error?: string; code?: string };

function child(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['--import', './test/fault-fs.ts', 'test/crash-child.ts', ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 120_000,
  });
  const line = r.stdout.trim().split('\n').at(-1) ?? '';
  return { killed: r.signal === 'SIGKILL', out: line ? JSON.parse(line) : null, stderr: r.stderr };
}

/** A project with one TSX composition committed, as the Studio leaves it. */
function setup() {
  const dir = tmpProject();
  const input = path.join(dir, '..', path.basename(dir) + '-in.json');
  fs.writeFileSync(input, JSON.stringify({ name: 'c', tsx: SOURCE }));
  const made = child(['run', dir, 'put_composition', input]).out as Answer;
  assert.ok(made.ok, made.error);
  return dir;
}
/** Runs one operation with a fault, then a process starting again on the project. */
function crash(dir: string, op: string, input: object, fault: object, o: { staleMs?: number } = {}) {
  const file = path.join(dir, '..', path.basename(dir) + `-${op}.json`);
  fs.writeFileSync(file, JSON.stringify(input));
  const run = child(['run', dir, op, file], { MOGA_FAULT: JSON.stringify(fault) });
  const look = child(['look', dir], { MOGA_LOCK_STALE_MS: String(o.staleMs ?? 0) }).out as Look;
  return { killed: run.killed, answer: run.out as Answer | null, look, text: (f: string) => fs.readFileSync(path.join(dir, f), 'utf8') };
}
const SET_B = { path: C, element: 't', attr: 'text', value: JSON.stringify('b') };
const TMP = String.raw`c\.tsx\..*\.tmp$`;
const has = (text: string, v: string) => text.includes(`text="${v}"`);

test('killed while the new body is written beside the file: the file is as it was, and history has nothing new', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'writeFileSync', match: TMP, action: 'kill', keep: 0.5 });
  assert.ok(r.killed);
  assert.ok(has(r.text(C), 'a'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition'],
  );
  assert.equal(r.look.undo?.undo?.op, 'put_composition', 'nothing changed outside MOGA');
});

test('killed before the rename: the file is as it was', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'renameSync', match: TMP, action: 'kill' });
  assert.ok(r.killed);
  assert.ok(has(r.text(C), 'a'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition'],
  );
});

test('killed after the rename, before the commit: the edit stays, recorded next time as made outside MOGA', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'renameSync', match: TMP, action: 'kill', when: 'after' });
  assert.ok(r.killed);
  assert.ok(has(r.text(C), 'b'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition'],
  );
  // the operation's author and name are lost: undo offers it as a change made outside MOGA, by the person
  assert.equal(r.look.undo?.undo?.op, 'outside');
});

test('killed half way through appending the commit: the torn line is skipped and the edit is an outside change', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'appendFileSync', match: 'commits\\.jsonl$', action: 'kill', keep: 0.5 });
  assert.ok(r.killed);
  assert.ok(has(r.text(C), 'b'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition'],
  );
  assert.equal(r.look.undo?.undo?.op, 'outside');
  // the next commit is whole: the torn tail was cut, not glued to it
  const again = child(['run', dir, 'set_tsx_attr', writeInput(dir, { ...SET_B, value: JSON.stringify('c') })]).out as Answer;
  assert.ok(again.ok, again.error);
  const lines = r.text('history/commits.jsonl').trim().split('\n');
  for (const l of lines) JSON.parse(l);
  assert.deepEqual(
    lines.map((l) => JSON.parse(l).op),
    ['start', 'put_composition', 'outside', 'set_tsx_attr'],
  );
});

test('killed after the commit, holding the lock: the next change waits for the lock to go stale', { timeout: 120_000 }, () => {
  const dir = setup();
  // a process that died holding the lock still holds it for staleMs (30 s by default; 5 s here)
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'rmSync', match: 'history/lock$', action: 'kill', nth: 2 }, { staleMs: 5_000 });
  assert.ok(r.killed);
  assert.ok(has(r.text(C), 'b'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition', 'set_tsx_attr'],
  );
  assert.ok(r.look.lockHeld);
  assert.ok(r.look.ms >= 4_000, `waited ${r.look.ms} ms for a dead process's lock`);
});

test(
  'a lock left by a process that is gone is taken at once',
  { timeout: 120_000, todo: '#2046: breakIfLeft waits staleMs even when the owner pid is not running on this computer' },
  () => {
    const dir = setup();
    const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'rmSync', match: 'history/lock$', action: 'kill', nth: 2 }, { staleMs: 5_000 });
    assert.ok(r.look.ms < 2_000, `waited ${r.look.ms} ms`);
  },
);

test('a full disk while the new body is written: the operation fails and the file is as it was', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'writeFileSync', match: TMP, action: 'ENOSPC', keep: 0.5 });
  assert.equal(r.answer?.ok, false);
  assert.equal(r.answer?.code, 'ENOSPC');
  assert.ok(has(r.text(C), 'a'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition'],
  );
});

test(
  'a full disk while the new body is written leaves no temporary file behind',
  { timeout: 120_000, todo: '#2046: ops/write-atomic.ts removes its .tmp only when the rename fails, not when the write does' },
  () => {
    const dir = setup();
    const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'writeFileSync', match: TMP, action: 'ENOSPC', keep: 0.5 });
    assert.deepEqual(r.look.left, []);
  },
);

test(
  'a full disk while history stores the body: the operation that answered an error left no change',
  { timeout: 120_000, todo: '#2046: the file is renamed in before history stores it; the change stays though the operation failed' },
  () => {
    const dir = setup();
    const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'writeSync', match: String.raw`history/objects/.*\.tmp$`, action: 'ENOSPC', keep: 0.3 });
    assert.equal(r.answer?.ok, false);
    assert.ok(has(r.text(C), 'a'), 'an operation that failed changed the file');
    assert.deepEqual(r.look.left, []);
  },
);

test('a full disk while history stores the body: today the edit stays on disk and is recorded as an outside change', { timeout: 120_000 }, () => {
  for (const fault of [
    { call: 'writeSync', match: String.raw`history/objects/.*\.tmp$`, action: 'ENOSPC', keep: 0.3 },
    { call: 'appendFileSync', match: 'commits\\.jsonl$', action: 'ENOSPC', keep: 0.5 },
  ]) {
    const dir = setup();
    const value = 'b';
    const r = crash(dir, 'set_tsx_attr', SET_B, fault);
    assert.equal(r.answer?.ok, false, `${fault.call}: answers the error`);
    assert.ok(has(r.text(C), value), `${fault.call}: but the file has the edit`);
    assert.equal(r.look.undo?.undo?.op, 'outside');
  }
});

test('the disk failing to flush the commit: the operation answers an error though its commit is there', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'fdatasyncSync', match: 'commits\\.jsonl$', action: 'EIO' });
  assert.equal(r.answer?.code, 'EIO');
  assert.ok(has(r.text(C), 'b'));
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition', 'set_tsx_attr'],
  );
});

const ASSET = 'assets/cardLabel.json';
const asset = (dir: string) => ({ name: 'cardLabel', asset: { ...JSON.parse(fs.readFileSync(path.join(dir, ASSET), 'utf8')), label: 'x'.repeat(40) } });

test(
  'a full disk or a kill while an asset is written leaves the asset whole',
  { timeout: 120_000, todo: '#2046: ops/project.ts writeJSON writes in place; a cut write leaves half a JSON file' },
  () => {
    for (const action of ['ENOSPC', 'kill']) {
      const dir = setup();
      const r = crash(dir, 'put_asset', asset(dir), { call: 'writeFileSync', match: 'assets/cardLabel\\.json$', action, keep: 0.4 });
      JSON.parse(r.text(ASSET));
    }
  },
);

test('a full disk while an asset is written: today it is cut in half, and the next change records the broken file', { timeout: 120_000 }, () => {
  const dir = setup();
  const was = fs.readFileSync(path.join(dir, ASSET), 'utf8');
  const r = crash(dir, 'put_asset', asset(dir), { call: 'writeFileSync', match: 'assets/cardLabel\\.json$', action: 'ENOSPC', keep: 0.4 });
  assert.equal(r.answer?.code, 'ENOSPC');
  assert.throws(() => JSON.parse(r.text(ASSET)), 'half an asset');
  assert.equal(r.look.undo?.undo?.op, 'outside');
  const next = child(['run', dir, 'set_tsx_attr', writeInput(dir, SET_B)]).out as Answer;
  assert.ok(next.ok, next.error);
  const commits = r
    .text('history/commits.jsonl')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const outside = commits.find((c) => c.op === 'outside');
  assert.deepEqual(
    outside.changes.map((c: { path: string }) => c.path),
    [ASSET],
  );
  // history still has the whole asset: the body before is in its store, so undo of that commit brings it back
  const before = outside.changes[0].before as string;
  assert.equal(fs.readFileSync(path.join(dir, 'history', 'objects', before), 'utf8'), was);
});

function writeInput(dir: string, input: object) {
  const file = path.join(dir, '..', path.basename(dir) + `-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(input));
  return file;
}

// ---- what a sync copy sends after such a start

const comp = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: 1 } }] }] };
async function pair(files: Record<string, unknown>) {
  const room = memoryRoom();
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, ...files }), 'room-2046', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  });
  one.start();
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-2046', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await settle();
  return { room, one, two };
}
/** A file as a cut write or a power cut leaves it, seen by the copy (as on its next start). */
function cut(sync: LiveSync, f: string, text: string) {
  const p = path.join(sync.dir, f);
  fs.writeFileSync(p, text);
  sync.noteWrite(p);
}

test(
  "a JSON file cut in half on one device is not sent over the other devices' whole copy",
  { timeout: 60_000, todo: '#2046: a JSON file that does not parse is sent as its text (ops/live-tsx.ts read keeps v for non-TSX)' },
  async () => {
    const { one, two } = await pair({ 'assets/card.json': { type: 'text', text: 'Hello' } });
    const whole = fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8');
    cut(one, 'assets/card.json', whole.slice(0, Math.floor(whole.length / 2)));
    await settle();
    try {
      assert.equal(fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8'), whole);
    } finally {
      one.stop();
      two.stop();
    }
  },
);

test('a JSON file cut in half on one device: today the other device gets the broken text', { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ 'assets/card.json': { type: 'text', text: 'Hello' } });
  const whole = fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8');
  const half = whole.slice(0, Math.floor(whole.length / 2));
  cut(one, 'assets/card.json', half);
  await settle();
  one.stop();
  two.stop();
  assert.equal(fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8'), half);
});

test(
  "a TSX composition left empty by a power cut does not empty the others' copy",
  { timeout: 60_000, todo: '#2046: an empty .tsx parses as a tree with no root, so sync sends every element removed' },
  async () => {
    const { one, two } = await pair({ [C]: SOURCE });
    cut(one, C, '');
    await settle();
    try {
      assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'a'));
    } finally {
      one.stop();
      two.stop();
    }
  },
);

test('a TSX composition left empty: today the other device loses its elements', { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ [C]: SOURCE, 'compositions/main.json': comp });
  assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'a'), 'the composition reached the other copy');
  cut(one, C, '');
  await settle();
  one.stop();
  two.stop();
  assert.ok(!fs.readFileSync(path.join(two.dir, C), 'utf8').includes('<Text'), 'the other copy lost the text');
});

test('a TSX composition cut part way (does not parse) is held: nothing is sent and the others keep theirs', { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ [C]: SOURCE });
  cut(one, C, SOURCE.slice(0, 40));
  await settle();
  one.stop();
  two.stop();
  assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'a'));
});

// ---- a power cut, approximated: what was written but never fsync'd is dropped

test('a power cut after a change answered: what is durable and what is not', { timeout: 120_000 }, () => {
  // history's objects are fsync'd and its log fdatasync'd before the change is answered; the project's own file is
  // renamed into place with no fsync of it or of its folder (ops/write-atomic.ts). After a power cut the log can name
  // a body the folder does not have: the file is the old one (the rename was not on the disk) or, on a file system that
  // does not order data before the rename, empty.
  const dir = setup();
  const old = fs.readFileSync(path.join(dir, C), 'utf8');
  const answer = child(['run', dir, 'set_tsx_attr', writeInput(dir, SET_B)]).out as Answer;
  assert.ok(answer.ok);
  // the rename never reached the disk
  fs.writeFileSync(path.join(dir, C), old);
  let look = child(['look', dir], { MOGA_LOCK_STALE_MS: '0' }).out as Look;
  assert.deepEqual(look.commits.at(-1)?.op, 'set_tsx_attr', 'the commit survived');
  assert.equal(look.undo?.undo?.op, 'outside', 'the old file reads as a change made outside MOGA');
  // the data never reached the disk: an empty composition, which the next change records as the person's
  fs.writeFileSync(path.join(dir, C), '');
  look = child(['look', dir], { MOGA_LOCK_STALE_MS: '0' }).out as Look;
  assert.equal(look.undo?.undo?.op, 'outside');
});
