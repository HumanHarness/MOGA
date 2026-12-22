// Whose a file written without MOGA is (docs/decisions/shared-serve.md#whose, formal/shared-serve/Watch.tla Honest and
// NoSilentOverwrite): an agent that says so gets its own files and nobody else's, whatever call comes next; what nobody
// named is made outside MOGA; and an operation never replaces a content the history does not have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Author } from '../core/history.ts';
import * as history from '../ops/history.ts';
import { nameChanges } from '../ops/history-names.ts';
import { Project } from '../ops/project.ts';
import { writeFileAtomic } from '../ops/write-atomic.ts';
import { tmpProject } from './helpers.ts';

const A = 'assets/a.json';
const B = 'assets/b.json';
const agent = (session: string): Author => ({ kind: 'agent', surface: 'mcp', session });
const doc = (v: string) => JSON.stringify({ v }) + '\n';

function open() {
  const dir = tmpProject();
  const p = new Project(dir);
  for (const f of [A, B]) fs.writeFileSync(path.join(dir, f), doc('start'));
  history.checkpoint(p);
  const start = history.head(p)!.id;
  return {
    p,
    write: (f: string, v: string) => fs.writeFileSync(path.join(dir, f), doc(v)),
    read: (f: string) => fs.readFileSync(path.join(dir, f), 'utf8'),
    made: () => history.commitsAfter(p, start),
    /** Who made each commit since the start, and of what. */
    log: () => history.commitsAfter(p, start).map((c) => [c.op, c.author.session ?? c.author.kind, c.changes.map((x) => x.path)]),
    op: (who: Author, f: string, run: () => void) => history.exclusive(p, () => history.around(p, { author: who, op: 'edit', message: 'edit' }, run)),
  };
}

test('two agents each write a file: each gets its own, and an operation of either takes neither', async () => {
  const x = open();
  x.write(A, 'by one');
  x.write(B, 'by two');
  await nameChanges(x.p, agent('one'), [A]);
  // the next to call is not taken for the writer
  await x.op(agent('one'), A, () => writeFileAtomic(path.join(x.p.dir, A), doc('operation')));
  assert.deepEqual(x.log(), [
    ['files', 'one', [A]],
    ['outside', 'person', [B]],
    ['edit', 'one', [A]],
  ]);
  // two says so after it was recorded: the version is its own now, in its place
  const { commits, files } = await nameChanges(x.p, agent('two'), [B], { message: 'a warmer blue' });
  assert.deepEqual(files, [B]);
  assert.deepEqual(x.log()[1], ['files', 'two', [B]]);
  assert.deepEqual([x.made()[1]!.id, x.made()[1]!.message], [commits[0], 'a warmer blue']);
});

test('a commit of several files named in part becomes two, and going back over them is as before', async () => {
  const x = open();
  x.write(A, 'by an editor');
  x.write(B, 'by an agent');
  const both = history.checkpoint(x.p);
  await x.op({ kind: 'person' }, A, () => writeFileAtomic(path.join(x.p.dir, A), doc('later')));
  const { commits } = await nameChanges(x.p, agent('one'), [B]);
  assert.deepEqual(x.log(), [
    ['outside', 'person', [A]],
    ['files', 'one', [B]],
    ['edit', 'person', [A]],
  ]);
  const [rest, mine, later] = x.made();
  assert.deepEqual([rest!.id, mine!.id, mine!.parent, later!.parent], [both, commits[0], rest!.id, mine!.id]);
  assert.equal(rest!.tree[B], history.commits(x.p).find((c) => c.op === 'start')!.tree[B], 'before the agent’s part');
  // undone one after the other: the later edit, the agent's file alone, then the editor's
  history.undo(x.p, { kind: 'person' });
  assert.deepEqual([x.read(A), x.read(B)], [doc('by an editor'), doc('by an agent')]);
  history.undo(x.p, { kind: 'person' });
  assert.deepEqual([x.read(A), x.read(B)], [doc('by an editor'), doc('start')]);
  history.undo(x.p, { kind: 'person' });
  assert.deepEqual([x.read(A), x.read(B)], [doc('start'), doc('start')]);
});

test('three writers in one commit: each names its own, in any order, and every version holds the ones before it', async () => {
  const x = open();
  const C = 'assets/c.json';
  for (const f of [A, B, C]) x.write(f, f);
  history.checkpoint(x.p);
  await nameChanges(x.p, agent('one'), [C]);
  await nameChanges(x.p, agent('two'), [B]);
  assert.deepEqual(x.log(), [
    ['outside', 'person', [A]],
    ['files', 'two', [B]],
    ['files', 'one', [C]],
  ]);
  const made = x.made();
  made.forEach((c, i) => {
    if (i) assert.equal(c.parent, made[i - 1]!.id);
    // a version's tree is the one before with its own changes on it
    const tree = { ...(i ? made[i - 1]! : history.commits(x.p).find((y) => y.op === 'start')!).tree };
    for (const y of c.changes) tree[y.path] = y.after!;
    assert.deepEqual(c.tree, tree);
  });
  // what is left named too: the first version is its author's under the id it always had
  const { commits } = await nameChanges(x.p, agent('three'), [A]);
  assert.deepEqual([commits, x.made()[0]!.author.session], [[made[0]!.id], 'three']);
});

test("an agent cannot name another's change, an operation's, one from before it connected, or what the history does not keep", async () => {
  const x = open();
  x.write(A, 'by one');
  await nameChanges(x.p, agent('one'), [A]);
  await x.op({ kind: 'person' }, B, () => writeFileAtomic(path.join(x.p.dir, B), doc('operation')));
  const before = x.log();
  const r = await nameChanges(x.p, agent('two'), [A, B, 'media/x.mp4', '../elsewhere.json']);
  assert.deepEqual([r.commits, r.files, r.refused.map((f) => f.file)], [[], [], [A, B, 'media/x.mp4', '../elsewhere.json']]);
  assert.deepEqual(x.log(), before);
  // its own, said twice, is one change
  assert.deepEqual((await nameChanges(x.p, agent('one'), [A])).files, [A]);
  assert.deepEqual(x.log(), before);
  x.write(A, 'yesterday');
  history.checkpoint(x.p);
  const since = new Date(Date.now() + 1000).toISOString();
  assert.equal((await nameChanges(x.p, agent('two'), [A], { since })).refused.length, 1);
});

test('a version that does not parse keeps its mark whoever it is put to', async () => {
  const x = open();
  fs.writeFileSync(path.join(x.p.dir, A), '{ "v": ');
  await nameChanges(x.p, agent('one'), [A]);
  assert.deepEqual([...history.brokenNow(x.p).keys()], [A]);
  assert.deepEqual(x.made()[0]!.broken, [A]);
  x.write(A, 'mended');
  await nameChanges(x.p, agent('one'), [A]);
  assert.equal(history.brokenNow(x.p).size, 0);
});

test('a file a program writes while an operation edits it is recorded, and the operation runs again on it', async () => {
  const x = open();
  let runs = 0;
  await x.op(agent('one'), A, () => {
    const read = JSON.parse(x.read(A)) as { v: string };
    // a program that takes no lock, between the read and the write
    if (!runs++) x.write(A, 'direct');
    writeFileAtomic(path.join(x.p.dir, A), doc(read.v + ' edited'));
  });
  assert.equal(runs, 2);
  assert.equal(x.read(A), doc('direct edited'));
  assert.deepEqual(x.log(), [
    ['outside', 'person', [A]],
    ['edit', 'one', [A]],
  ]);
});

test('one whose file changes each time it runs fails with its code, and leaves the file as the program wrote it', async () => {
  const x = open();
  let runs = 0;
  const edit = x.op(agent('one'), A, () => {
    writeFileAtomic(path.join(x.p.dir, B), doc(`first ${runs}`));
    x.write(A, `direct ${++runs}`);
    writeFileAtomic(path.join(x.p.dir, A), doc('edited'));
  });
  await assert.rejects(edit, { code: 'history/changed_meanwhile' });
  assert.deepEqual([runs, x.read(A), x.read(B)], [2, doc('direct 2'), doc('start')]);
  // an operation may write one file twice, and remove one and write it again
  await x.op(agent('one'), B, () => {
    const file = path.join(x.p.dir, B);
    writeFileAtomic(file, doc('1'));
    writeFileAtomic(file, doc('2'));
    fs.rmSync(file);
    writeFileAtomic(file, doc('3'));
  });
  assert.equal(x.read(B), doc('3'));
});
