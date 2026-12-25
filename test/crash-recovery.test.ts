// What a desktop project looks like after its process ends, or its disk fills, part way through a change (#2046). A
// change writes the file beside its place, puts its new body in history's store (fsync'd) and renames it in
// (ops/write-atomic.ts, ops/project.ts writeJSON), flushes the files it changed and their folders, appends the commit
// (fdatasync'd) and lets go of the project's lock. A commit that fails puts the files back as they were. Each case runs one operation in a child process with one
// file system call made to fail (test/fault-fs.ts: SIGKILL, ENOSPC or EIO, with the bytes a cut write leaves), then
// starts a process on the project again (test/crash-child.ts look) and checks what a person and a sync copy find.
//
// What this proves: a process ending (SIGKILL) and a full or failing disk at each step. A power cut is only
// approximated (the last case checks that every write a commit names is flushed before it); a real power cut is not
// tested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { thisDevice } from '../ops/device.ts';
import * as history from '../ops/history.ts';
import { noted, noteWrite } from '../ops/history-note.ts';
import { journal } from '../ops/history-recovery.ts';
import { filmProject } from './helpers.ts';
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
  // Windows has no signals: a process killed ends with code 1 and no answer
  const killed = process.platform === 'win32' ? r.status === 1 && !line : r.signal === 'SIGKILL';
  return { killed, out: line ? JSON.parse(line) : null, stderr: r.stderr };
}

/** A project with one TSX composition committed, as the Studio leaves it. */
function setup() {
  const dir = filmProject();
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
  const look = child(['look', dir], { MOGA_LOCK_STALE_MS: String(o.staleMs ?? 0), MOGA_LOCK_BEAT_MS: '100' }).out as Look;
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

test('a lock left by a process of this computer that is gone is taken at once', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'rmSync', match: 'history/lock$', action: 'kill', nth: 2 }, { staleMs: 5_000 });
  assert.ok(r.killed);
  assert.ok(r.look.lockHeld, 'the lock was left');
  assert.ok(r.look.ms < 2_000, `waited ${r.look.ms} ms`);
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition', 'set_tsx_attr'],
  );
});

test("another computer's lock (a shared folder) is not broken by this computer's pid check", { timeout: 120_000 }, () => {
  const dir = setup();
  const lock = path.join(dir, 'history', 'lock');
  fs.mkdirSync(lock);
  // a pid that runs nowhere here, on a computer of another name
  fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid: 2 ** 22 + 7, token: 'elsewhere', host: 'another-computer' }));
  // past staleMs its beat is all that says it is left, and another computer's waits for hardMs (10 min): still
  // waiting after 4 s, where a lock of this computer's with that pid is taken at once
  const r = spawnSync(process.execPath, ['test/crash-child.ts', 'look', dir], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, MOGA_LOCK_STALE_MS: '500' },
    timeout: 4_000,
  });
  assert.equal(r.signal, 'SIGTERM', `took another computer's lock: ${r.stdout}`);
  assert.ok(fs.existsSync(path.join(lock, 'owner')));
});

/** A process starting on the project while a lock of the given owner is held and still beating (its folder touched
 * every 100 ms): whether it took the lock within 4 s. */
async function lookWhileBeating(owner: object) {
  const dir = setup();
  const lock = path.join(dir, 'history', 'lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify(owner));
  const beat = setInterval(() => {
    const now = new Date();
    if (fs.existsSync(lock)) fs.utimesSync(lock, now, now);
  }, 100);
  try {
    const c = spawn(process.execPath, ['test/crash-child.ts', 'look', dir], {
      cwd: repo,
      env: { ...process.env, MOGA_LOCK_STALE_MS: '500', MOGA_LOCK_BEAT_MS: '200' },
    });
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    const done = await new Promise<boolean>((ok) => {
      const t = setTimeout(() => {
        c.kill('SIGTERM');
        ok(false);
      }, 4_000);
      c.on('exit', () => {
        clearTimeout(t);
        ok(true);
      });
    });
    return { took: done, out, ownerLeft: fs.existsSync(path.join(lock, 'owner')) };
  } finally {
    clearInterval(beat);
  }
}
// a pid that runs nowhere here
const DEAD = 2 ** 22 + 7;

test('a beating lock of another machine with this host name (WSL and Windows, two Macs of one name) is not broken', { timeout: 30_000 }, async () => {
  const r = await lookWhileBeating({ pid: DEAD, token: 'twin', host: os.hostname(), machine: 'another-moga-home' });
  assert.equal(r.took, false, `took the twin machine's lock: ${r.out}`);
  assert.ok(r.ownerLeft);
});

test("a beating lock with this machine's id and a pid not running here (a cloned machine) is not broken", { timeout: 30_000 }, async () => {
  const r = await lookWhileBeating({ pid: DEAD, token: 'clone', host: os.hostname(), machine: thisDevice().id });
  assert.equal(r.took, false, `took a lock that is still beating: ${r.out}`);
  assert.ok(r.ownerLeft);
});

test('a MOGA home that cannot save its id names no machine in a lock', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  // a place device.json can be neither read nor written, as a full disk or a read-only home leaves it
  fs.mkdirSync(path.join(home, 'device.json'));
  const r = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', "const { newOwner } = await import('./ops/history-lock.ts'); process.stdout.write(JSON.stringify(newOwner()));"],
    { cwd: repo, encoding: 'utf8', env: { ...process.env, MOGA_HOME: home } },
  );
  assert.equal(JSON.parse(r.stdout).machine, '', r.stderr);
});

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

test('a full disk while the new body is written leaves no temporary file behind', { timeout: 120_000 }, () => {
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'writeFileSync', match: TMP, action: 'ENOSPC', keep: 0.5 });
  assert.deepEqual(r.look.left, []);
});

// history keeps the new body before the file is replaced, and a commit that fails puts the file back: an operation
// that answers an error leaves the project as it was, and no temporary file in it or in history's store
for (const [name, fault] of [
  ['history stores the body', { call: 'writeSync', match: String.raw`history/objects/.*\.tmp$`, action: 'ENOSPC', keep: 0.3 }],
  ['history flushes the body', { call: 'fsyncSync', match: String.raw`history/objects/.*\.tmp$`, action: 'EIO' }],
  ['the file is flushed before the rename', { call: 'fsyncSync', match: TMP, action: 'EIO' }],
  ['its folder is flushed before the commit', { call: 'fsyncSync', match: 'compositions$', action: 'EIO' }],
  ['the commit is appended', { call: 'appendFileSync', match: 'commits\\.jsonl$', action: 'ENOSPC', keep: 0.5 }],
  ['the commit is flushed', { call: 'fdatasyncSync', match: 'commits\\.jsonl$', action: 'EIO' }],
] as const)
  test(`a disk failing while ${name}: the operation that answered an error left no change`, { timeout: 120_000 }, () => {
    const dir = setup();
    const r = crash(dir, 'set_tsx_attr', SET_B, fault);
    assert.equal(r.answer?.ok, false);
    assert.equal(r.answer?.code, fault.action);
    assert.ok(has(r.text(C), 'a'), 'an operation that failed changed the file');
    assert.deepEqual(r.look.left, []);
    assert.deepEqual(
      r.look.commits.map((c) => c.op),
      ['start', 'put_composition'],
    );
    assert.equal(r.look.undo?.undo?.op, 'put_composition', 'nothing reads as changed outside MOGA');
    // and the next change is recorded whole after it
    const again = child(['run', dir, 'set_tsx_attr', writeInput(dir, SET_B)]).out as Answer;
    assert.ok(again.ok, again.error);
    assert.deepEqual(
      r
        .text('history/commits.jsonl')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l).op),
      ['start', 'put_composition', 'set_tsx_attr'],
    );
  });

test('a system that refuses to flush a file opened only for reading (Windows) keeps the edit and its commit', { timeout: 120_000 }, () => {
  // FlushFileBuffers needs write access: on Windows every fsync of a descriptor opened 'r' answers EPERM, a folder's too
  const dir = setup();
  const r = crash(dir, 'set_tsx_attr', SET_B, { call: 'fsyncSync', match: '.', readOnly: true, every: true, action: 'EPERM' });
  assert.equal(r.answer?.ok, true, r.answer?.error);
  assert.ok(has(r.text(C), 'b'), 'the edit is kept');
  assert.deepEqual(
    r.look.commits.map((c) => c.op),
    ['start', 'put_composition', 'set_tsx_attr'],
  );
});

const ASSET = 'assets/cardLabel.json';
const asset = (dir: string) => ({ name: 'cardLabel', asset: { ...JSON.parse(fs.readFileSync(path.join(dir, ASSET), 'utf8')), label: 'x'.repeat(40) } });

test('a full disk or a kill while an asset is written leaves the asset whole', { timeout: 120_000 }, () => {
  for (const action of ['ENOSPC', 'kill'] as const) {
    const dir = setup();
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, ASSET), JSON.stringify({ type: 'text', props: { text: 'label' } }));
    const was = fs.readFileSync(path.join(dir, ASSET), 'utf8');
    // the asset is written beside its place (writeJSON): the cut write is that one
    const r = crash(dir, 'put_asset', asset(dir), { call: 'writeFileSync', match: String.raw`assets/cardLabel\.json(\..*\.tmp)?$`, action, keep: 0.4 });
    assert.equal(r.text(ASSET), was, `${action}: the asset is as it was`);
    if (action === 'ENOSPC') {
      assert.equal(r.answer?.code, 'ENOSPC');
      assert.deepEqual(r.look.left, []);
      assert.notEqual(r.look.undo?.undo?.op, 'put_asset');
    } else assert.ok(r.killed);
  }
});

// what MOGA keeps of a project beside its compositions is written whole too: beside its place, then renamed over it
const KEPT = [
  ['tokens.json', { brand: { ink: { $type: 'color', $value: '#123456' } } }, 'put_token', { ref: '{brand.red}', type: 'color', value: '#d93025' }],
  ['descriptions.json', {}, 'describe', { ref: 'composition:teaser', text: 'x'.repeat(200) }],
  ['library/folders.json', {}, 'make_folder', { folder: '片头' }],
  ['moga.json', null, 'clip_height', { height: 480 }],
] as const;
for (const [file, first, op, input] of KEPT)
  test(`a full disk or a kill while ${file} is written leaves it whole`, { timeout: 120_000 }, () => {
    for (const action of ['ENOSPC', 'kill'] as const) {
      const dir = setup();
      const at = path.join(dir, file);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      if (first) fs.writeFileSync(at, JSON.stringify(first));
      const was = fs.readFileSync(at, 'utf8');
      const match = `${file.replaceAll('.', String.raw`\.`)}(\\..*\\.tmp)?$`;
      const r = crash(dir, op, input, { call: 'writeFileSync', match, action, keep: 0.4 });
      assert.equal(r.text(file), was, `${action}: ${file} is as it was`);
      if (action === 'ENOSPC') {
        assert.equal(r.answer?.code, 'ENOSPC');
        assert.deepEqual(r.look.left, []);
      } else assert.ok(r.killed);
    }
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

test("a JSON file cut in half on one device is held: not sent over the others' whole copy, and said why", { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ 'assets/card.json': { type: 'text', text: 'Hello' } });
  const whole = fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8');
  const half = whole.slice(0, Math.floor(whole.length / 2));
  cut(one, 'assets/card.json', half);
  await settle();
  try {
    assert.equal(fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8'), whole);
    assert.deepEqual(one.status().held, ['assets/card.json']);
    assert.deepEqual(one.status().heldWhy, { 'assets/card.json': 'parse' });
    // the other copy changes it meanwhile: the broken file here is not written over, and that change is kept for it
    cut(two, 'assets/card.json', JSON.stringify({ type: 'text', text: 'Hello', size: 2 }, null, 2) + '\n');
    await settle();
    assert.equal(fs.readFileSync(path.join(one.dir, 'assets/card.json'), 'utf8'), half);
    // written whole again here: it syncs, with the other copy's change kept
    cut(one, 'assets/card.json', JSON.stringify({ type: 'text', text: 'Hi' }, null, 2) + '\n');
    await settle();
    assert.equal(one.status().held, undefined);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(two.dir, 'assets/card.json'), 'utf8')), { type: 'text', text: 'Hi', size: 2 });
  } finally {
    one.stop();
    two.stop();
  }
});

test('a new JSON file that does not parse is held and said why, and syncs once whole', { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ 'assets/card.json': { type: 'text', text: 'Hello' } });
  try {
    cut(one, 'assets/fresh.json', '{"type":"text","te');
    await settle();
    assert.equal(fs.existsSync(path.join(two.dir, 'assets/fresh.json')), false);
    assert.deepEqual(one.status().heldWhy, { 'assets/fresh.json': 'parse' });
    cut(one, 'assets/fresh.json', JSON.stringify({ type: 'text', text: 'Fresh' }, null, 2) + '\n');
    await settle();
    assert.equal(one.status().held, undefined);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(two.dir, 'assets/fresh.json'), 'utf8')), { type: 'text', text: 'Fresh' });
  } finally {
    one.stop();
    two.stop();
  }
});

test("a component's tsconfig.json with comments (JSONC) syncs as its text and is never held as a broken file", { timeout: 60_000 }, async () => {
  const TS = 'components/card/tsconfig.json';
  const jsonc = '{\n  // the card\'s own settings\n  "compilerOptions": { "strict": true, },\n}\n';
  const { one, two } = await pair({ [TS]: jsonc, 'components/card/component.tsx': 'export default () => null;\n' });
  try {
    assert.equal(fs.readFileSync(path.join(two.dir, TS), 'utf8'), jsonc, 'it reached the other copy');
    assert.equal(one.status().held, undefined);
    cut(one, TS, jsonc.replace('true', 'false'));
    await settle();
    assert.equal(one.status().held, undefined);
    assert.equal(fs.readFileSync(path.join(two.dir, TS), 'utf8'), jsonc.replace('true', 'false'), 'an edit syncs');
  } finally {
    one.stop();
    two.stop();
  }
});

test("a TSX composition left empty by a power cut does not empty the others' copy", { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ [C]: SOURCE, 'compositions/main.json': comp });
  assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'a'), 'the composition reached the other copy');
  cut(one, C, '');
  await settle();
  try {
    assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'a'));
    assert.deepEqual(one.status().heldWhy, { [C]: 'empty' });
    cut(one, C, SOURCE.replace('text="a"', 'text="z"'));
    await settle();
    assert.equal(one.status().held, undefined);
    assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'z'));
  } finally {
    one.stop();
    two.stop();
  }
});

test('a text file left with no bytes where it had some is held, and an empty one that was empty is not', { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ 'TASTE.md': '# Taste\n\nCalm.\n' });
  cut(one, 'TASTE.md', '');
  await settle();
  try {
    assert.equal(fs.readFileSync(path.join(two.dir, 'TASTE.md'), 'utf8'), '# Taste\n\nCalm.\n');
    assert.deepEqual(one.status().heldWhy, { 'TASTE.md': 'empty' });
    // removed on purpose: that is sent
    fs.rmSync(path.join(one.dir, 'TASTE.md'));
    one.noteWrite(path.join(one.dir, 'TASTE.md'));
    await settle();
    assert.equal(fs.existsSync(path.join(two.dir, 'TASTE.md')), false);
    assert.equal(one.status().held, undefined, 'deleting it lets it go');
  } finally {
    one.stop();
    two.stop();
  }
});

test('a TSX composition cut part way (does not parse) is held: nothing is sent and the others keep theirs', { timeout: 60_000 }, async () => {
  const { one, two } = await pair({ [C]: SOURCE });
  cut(one, C, SOURCE.slice(0, 40));
  await settle();
  one.stop();
  two.stop();
  assert.ok(has(fs.readFileSync(path.join(two.dir, C), 'utf8'), 'a'));
});

test('a TSX file sync writes again in its canonical bytes is written beside it and renamed in, never in place', async () => {
  const { TsxFiles } = await import('../ops/live-tsx.ts');
  const files = new TsxFiles();
  await files.ready();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-canonical-'));
  const abs = path.join(dir, 'c.tsx');
  fs.writeFileSync(abs, SOURCE.replace('<Text id="t" text="a" />', '<Text   id="t"   text="a"/>'));
  const direct: string[] = [];
  const write = fs.writeFileSync;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (f === abs) direct.push(String(f));
    return (write as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.writeFileSync;
  try {
    files.load({}, C, abs, undefined);
  } finally {
    fs.writeFileSync = write;
  }
  assert.ok(has(fs.readFileSync(abs, 'utf8'), 'a'));
  assert.notEqual(fs.readFileSync(abs, 'utf8'), SOURCE.replace('<Text id="t" text="a" />', '<Text   id="t"   text="a"/>'), 'written again');
  assert.deepEqual(direct, [], 'a full disk part way must not leave the composition cut');
});

// ---- a power cut, approximated: every write a commit names reaches the disk before the commit does

test('a power cut after a change answered: the file, its folder and the body are flushed before the commit, the file once', { timeout: 120_000 }, () => {
  // A power cut drops what was never fsync'd. The commit is flushed (fdatasync) before the change is answered; before
  // it, the file the change renamed in, the folder that names it, and history's store must be on the disk too, or the
  // commit names a body the folder does not have (formal/sync/CrashWrite.tla CommitOnDisk). The file's body was
  // flushed as its temporary file before the rename, and is not flushed again (FlushFileBuffers is slow on Windows).
  const dir = setup();
  const trace = path.join(dir, '..', path.basename(dir) + '-trace.txt');
  const answer = child(['run', dir, 'set_tsx_attr', writeInput(dir, SET_B)], { MOGA_FAULT_TRACE: trace }).out as Answer;
  assert.ok(answer.ok, answer.error);
  const calls = fs.readFileSync(trace, 'utf8').trim().split('\n');
  const at = (re: RegExp) => calls.findIndex((l) => re.test(l));
  const commit = at(/^appendFileSync .*commits\.jsonl$/);
  const store = at(/^fsyncSync .*history\/objects\/.*\.tmp$/);
  const temp = at(/^fsyncSync .*compositions\/c\.tsx\..*\.tmp$/);
  const rename = at(/^renameSync .*compositions\/c\.tsx\..*\.tmp$/);
  const folder = at(/^fsyncSync .*compositions$/);
  const objects = at(/^fsyncSync .*history\/objects$/);
  assert.ok(store >= 0 && temp >= 0 && rename >= 0 && folder >= 0 && objects >= 0 && commit >= 0, calls.join('\n'));
  assert.ok(store < rename, 'the body is in history before the file is replaced');
  assert.ok(temp < rename && rename < folder && folder < commit && objects < commit, 'flushed before the commit');
  assert.equal(at(/^fsyncSync .*compositions\/c\.tsx$/), -1, 'the file is not flushed again after its rename');
});

test("a project's first change: the bodies it starts from are in history's folder on the disk before the start commit", { timeout: 120_000 }, () => {
  // around stores the start's bodies before the operation runs, and record writes the start commit first: their folder
  // must be flushed before that line names them
  const dir = filmProject();
  fs.rmSync(path.join(dir, 'history'), { recursive: true, force: true });
  const trace = path.join(dir, '..', path.basename(dir) + '-trace.txt');
  const answer = child(['run', dir, 'put_composition', writeInput(dir, { name: 'c', tsx: SOURCE })], { MOGA_FAULT_TRACE: trace }).out as Answer;
  assert.ok(answer.ok, answer.error);
  const calls = fs.readFileSync(trace, 'utf8').trim().split('\n');
  const start = calls.findIndex((l) => /^appendFileSync .*commits\.jsonl$/.test(l));
  const objects = calls.findIndex((l) => /^fsyncSync .*history\/objects$/.test(l));
  assert.ok(start >= 0 && objects >= 0, calls.join('\n'));
  assert.ok(objects < start, 'the start bodies are flushed before the start commit');
  // history/ was made for this change: the project's folder names it, and is flushed before the start commit too
  const project = calls.findIndex((l) => l === `fsyncSync ${dir.replaceAll(path.sep, '/')}`);
  assert.ok(project >= 0 && project < start, `the project's folder is flushed before the start commit:\n${calls.join('\n')}`);
  assert.deepEqual(
    fs
      .readFileSync(path.join(dir, 'history', 'commits.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l).op),
    ['start', 'put_composition'],
  );
});

test("a power cut between an operation's rename and its commit: the new body was on the disk before the rename", { timeout: 120_000 }, () => {
  // a rename may reach the disk before the data it points at: flushed only at the commit, the file could be left empty
  // with no commit naming it (formal/sync/CrashWrite.tla WholeFile, TempSync)
  const dir = setup();
  const trace = path.join(dir, '..', path.basename(dir) + '-trace.txt');
  const answer = child(['run', dir, 'set_tsx_attr', writeInput(dir, SET_B)], { MOGA_FAULT_TRACE: trace }).out as Answer;
  assert.ok(answer.ok, answer.error);
  const calls = fs.readFileSync(trace, 'utf8').trim().split('\n');
  const temp = calls.findIndex((l) => /^fsyncSync .*compositions\/c\.tsx\..*\.tmp$/.test(l));
  const rename = calls.findIndex((l) => /^renameSync .*compositions\/c\.tsx\..*\.tmp$/.test(l));
  assert.ok(rename >= 0, calls.join('\n'));
  assert.ok(temp >= 0 && temp < rename, 'the temporary body is flushed before it replaces the file');
});

// What an agent's operation notes before each write (ops/history-note.ts) is not flushed, so a power cut can leave it, or
// the content it names, damaged. Here the damage is made by hand after two files were written and nothing was committed.
for (const [name, damage, back] of [
  ['nothing damaged: both files are put back', () => {}, true],
  [
    'a line of the note damaged',
    (_dir: string, note: string) => fs.writeFileSync(note, fs.readFileSync(note, 'utf8').replace(/^.{20}/, '\0'.repeat(20))),
    false,
  ],
  ['a content it names gone', (dir: string, _note: string, kept: string) => fs.rmSync(path.join(dir, 'history', 'objects', kept)), false],
  ['a content it names empty', (dir: string, _note: string, kept: string) => fs.writeFileSync(path.join(dir, 'history', 'objects', kept), ''), false],
] as const)
  test(`an agent's operation cut off between its writes, ${name}; the project can be changed again`, { timeout: 120_000 }, async () => {
    const dir = setup();
    const files = [C, 'compositions/d.tsx'];
    fs.writeFileSync(path.join(dir, files[1]!), SOURCE.replaceAll('"c"', '"d"'));
    const p = createContext(dir).project;
    await history.exclusive(p, () => history.record(p, { author: { kind: 'person' }, op: 'edit', message: 'd' }));
    const { id, tree } = history.head(p)!;
    const was = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
    const wrote = was.map((t) => t.replace('text="a"', 'text="b"'));
    files.forEach((file, i) => {
      noteWrite(dir, { call: 'lost', base: id, file, before: tree[file]!, body: createHash('sha256').update(wrote[i]!).digest('hex') });
      fs.writeFileSync(path.join(dir, file), wrote[i]!);
    });
    damage(dir, journal(dir) + '.writes', tree[files[1]!]!);
    const found = await history.exclusive(p, () => files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')));
    assert.deepEqual(found, back ? was : wrote);
    assert.ok(!noted(dir));
  });
