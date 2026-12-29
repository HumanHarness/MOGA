// History's own files are read without the lock (a diff, read_assignment), so another process must never be seen half
// way through writing them: an object (a file's body under its hash) is written beside its place and renamed in, and
// the commit log's last line counts only once its newline is there. Both were seen failing as "Unexpected end of JSON
// input" (orchestrate.test.ts in CI, history.diff on an object being written).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { filmProject, jsonProject } from './helpers.ts';
import { editFilm, FILM, retitled, titleIn } from './film.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { atomicWrites, tempBeside, writeFileAtomic } from '../ops/write-atomic.ts';
import { ATOMIC_TEMP, tempPid } from '../core/atomic-temp.ts';
import crypto from 'node:crypto';
import { syncKind } from '../ops/sync-kinds.ts';
import { sweepTemps } from '../ops/history-files.ts';
import { putAsideBack, setAside } from '../ops/history-aside.ts';

test('a commit log line another process is still appending is not read, and nothing fails on it', () => {
  const dir = filmProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const log = path.join(dir, 'history', 'commits.jsonl');
  const whole = fs.readFileSync(log, 'utf8');
  const one = JSON.parse(whole.trim().split('\n').at(-1)!);
  // the next commit's line, half appended
  fs.appendFileSync(log, JSON.stringify({ ...one, id: 'zz-half', message: 'half' }).slice(0, 40));
  assert.deepEqual(
    history.commits(p).map((c) => c.id),
    whole
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l).id),
  );
});

test('an object is written beside its place and renamed in, so a reader never opens one half written', () => {
  const dir = filmProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const objects = path.join(dir, 'history', 'objects');
  editFilm(dir, retitled('a new body to store'));
  const direct: string[] = [];
  const write = fs.writeFileSync;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (typeof f === 'string' && path.dirname(f) === objects) direct.push(path.basename(f));
    return (write as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.writeFileSync;
  let c: history.Commit | null;
  try {
    c = history.record(p, { author: { kind: 'person' }, op: 'test', message: 'store a body' });
  } finally {
    fs.writeFileSync = write;
  }
  assert.ok(c);
  assert.deepEqual(
    direct.filter((n) => !n.endsWith('.tmp')),
    [],
    'no object is written in place',
  );
  const h = c.tree[FILM]!;
  assert.equal(titleIn(fs.readFileSync(path.join(objects, h), 'utf8')), 'a new body to store');
  assert.deepEqual(
    fs.readdirSync(objects).filter((n) => n.endsWith('.tmp')),
    [],
    'nothing is left beside them',
  );
});

test('a commit line cut short by a crash is cut off before the next commit, and a bad line never hides the rest', () => {
  const dir = filmProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const log = path.join(dir, 'history', 'commits.jsonl');
  const one = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').at(-1)!);
  // a process that died half way through its line (full disk, crash, a tab killed while writing)
  fs.appendFileSync(log, JSON.stringify({ ...one, id: 'zz-torn' }).slice(0, 40));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')), name: 'after' }) + '\n');
  const c = history.record(p, { author: { kind: 'person' }, op: 'test', message: 'after a crash' });
  assert.ok(c);
  assert.equal(history.head(p)?.id, c.id);
  assert.ok(
    fs
      .readFileSync(log, 'utf8')
      .split('\n')
      .every((l) => !l || JSON.parse(l)),
    'every line is whole',
  );
  // a log already glued together by an older MOGA still reads: the bad line is skipped, the commits around it kept
  fs.appendFileSync(log, '{"id":"glued{' + JSON.stringify({ ...one, id: 'zz-whole' }) + '\n');
  fs.appendFileSync(log, JSON.stringify({ ...one, id: 'zz-next' }) + '\n');
  assert.deepEqual(
    history
      .commits(p)
      .map((x) => x.id)
      .slice(-2),
    [c.id, 'zz-next'],
  );
});

test('an object cut short (left empty by a power cut before it reached the disk) is written again by the next commit', () => {
  const dir = filmProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const file = path.join(dir, FILM);
  const h = history.head(p)!.tree[FILM]!;
  const obj = path.join(dir, 'history', 'objects', h);
  fs.writeFileSync(obj, '');
  // the same body again, as a later commit stores it (an undo back to it, or a change undone by hand)
  const doc = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, doc.replace('\n', '\n '));
  history.record(p, { author: { kind: 'person' }, op: 'test', message: 'changed' });
  fs.writeFileSync(file, doc);
  history.record(p, { author: { kind: 'person' }, op: 'test', message: 'back' });
  assert.equal(fs.readFileSync(obj, 'utf8'), doc);
});

test('a read outside a change never writes back over a file another process wrote after it read', () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  const file = path.join(dir, 'compositions', 'teaser.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.notes = [{ id: 'nrace1', t: 1, text: 'old', author: 'human', status: 'open' }];
  fs.writeFileSync(file, JSON.stringify(doc));
  // another process writes the composition between this read and its write-back
  const theirs = JSON.stringify({ ...doc, notes: undefined, meta: { ...doc.meta, label: 'theirs' } });
  const read = fs.readFileSync;
  let once = false;
  fs.readFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    const out = (read as (...a: unknown[]) => unknown)(f, ...rest);
    if (f === file && !once) {
      once = true;
      fs.writeFileSync(file, theirs);
      const later = new Date(Date.now() + 5000);
      fs.utimesSync(file, later, later);
    }
    return out;
  }) as typeof fs.readFileSync;
  try {
    p.get('compositions', 'teaser');
  } finally {
    fs.readFileSync = read;
  }
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).meta.label, 'theirs');
});

// ---- an operation whose commit fails puts back only its own writes (#2046 review)

const who = (op: string) => ({ author: { kind: 'agent' as const, by: { chat: 'c1', message: 'm1' } }, op, message: op });
/** appendFileSync on the commit log fails once with a full disk, as the record step meets it. */
function failNextCommit() {
  const append = fs.appendFileSync;
  fs.appendFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (typeof f === 'string' && f.endsWith('commits.jsonl')) {
      fs.appendFileSync = append;
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return (append as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.appendFileSync;
  return () => (fs.appendFileSync = append);
}

test("an unlocked operation whose commit fails puts back only what it wrote, never another operation's or a person's change", async () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const at = (f: string) => path.join(dir, f);
  const read = (f: string) => fs.readFileSync(at(f), 'utf8');
  const was = { a: read('assets/cardLabel.json'), d: read('assets/ctaButton.json') };
  const body = (label: string) => JSON.stringify({ ...JSON.parse(was.a), label }, null, 2) + '\n';
  let resume!: () => void;
  const paused = new Promise<void>((ok) => (resume = ok));
  let started!: () => void;
  const running = new Promise<void>((ok) => (started = ok));
  // a conversation's turn (chat_send: mutates, unlocked) wraps a long run in one around, without the lock
  const turn = history.around(p, who('chat_send'), async () => {
    writeFileAtomic(at('assets/cardLabel.json'), body('turn'));
    writeFileAtomic(at('assets/ctaButton.json'), body('turn-d'));
    started();
    await paused;
  });
  await running;
  // meanwhile another operation commits under the lock, and a person edits a file the turn wrote
  await history.exclusive(p, () => history.around(p, who('put_asset'), () => writeFileAtomic(at('assets/botCard.json'), body('locked'))));
  fs.writeFileSync(at('assets/ctaButton.json'), body('person'));
  const restore = failNextCommit();
  resume();
  try {
    await assert.rejects(turn, /ENOSPC/);
  } finally {
    restore();
  }
  assert.equal(read('assets/botCard.json'), body('locked'), "the other operation's committed change stays");
  assert.equal(read('assets/ctaButton.json'), body('person'), "the person's edit after the turn's write stays");
  assert.equal(read('assets/cardLabel.json'), was.a, "the turn's own write, unchanged since, is put back");
  assert.equal(history.commits(p).at(-1)!.op, 'put_asset');
});

test("a write after an operation ended, from a timer its writes set (live sync's apply), is not kept as that operation's", async () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const at = (f: string) => path.join(dir, f);
  const later: Promise<void>[] = [];
  // live sync hears each write and answers later: an apply from the room, by a timer, and one under exclusiveAfter
  const hear = (file: string) => {
    if (!file.endsWith('cardLabel.json')) return;
    later.push(new Promise((ok) => setTimeout(() => (writeFileAtomic(at('assets/remote-timer.json'), '{"from":"timer"}\n'), ok()), 20)));
  };
  // and a callback the operation itself set, which follows changes through exclusiveAfter
  const follow = () =>
    later.push(
      new Promise((ok) =>
        setTimeout(() => void history.exclusiveAfter(dir, () => writeFileAtomic(at('assets/remote-locked.json'), '{"from":"locked"}\n')).then(ok), 20),
      ),
    );
  atomicWrites.add(hear);
  try {
    await history.exclusive(p, () => history.around(p, who('put_asset'), () => (writeFileAtomic(at('assets/cardLabel.json'), '{"label":"x"}\n'), follow())));
    await Promise.all(later);
  } finally {
    atomicWrites.delete(hear);
  }
  const stored = (b: string) => fs.existsSync(path.join(dir, 'history', 'objects', crypto.createHash('sha256').update(b).digest('hex')));
  assert.equal(stored('{"from":"timer"}\n'), false, "the ended operation's keep heard the timer's write");
  assert.equal(stored('{"from":"locked"}\n'), false, "the ended operation's keep heard the write under exclusiveAfter");
});

test("a temporary file a killed write left beside a project file is not history's or sync's, and is swept once a minute old", async (t) => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  const at = (f: string) => path.join(dir, f);
  const dead = 2 ** 22 + 7;
  // writeFileAtomic's and history's store's `<file>.moga-<pid>-<random>.tmp`, and the store's from before `<hash>.<pid>-<hex>.tmp`
  const old = [
    `components/card/index.ts.moga-${dead}-k3j9x.tmp`,
    `assets/cardLabel.json.moga-${dead}-a1b2.tmp`,
    `history/objects/${'a'.repeat(64)}.${dead}-0a0b0c.tmp`,
  ];
  const fresh = `components/card/index.ts.moga-${dead}-zz9.tmp`;
  // a process still running here may keep one longer (a file it replaced, kept aside until its commit lands)
  const kept = `assets/ctaButton.json.moga-${process.pid}-a1b2.tmp`;
  // a person's own files that only look like one: never touched
  const theirs = ['assets/x.2024.take1.tmp', `assets/clip.json.${dead}.a1b2.tmp`, `assets/${'a'.repeat(64)}.${dead}-0a0b0c.tmp`];
  const minuteAgo = new Date(Date.now() - 2 * 60_000);
  for (const f of [...old, fresh, kept, ...theirs]) {
    fs.mkdirSync(path.dirname(at(f)), { recursive: true });
    fs.writeFileSync(at(f), '{"half":');
  }
  for (const f of [...old, kept, ...theirs]) fs.utimesSync(at(f), minuteAgo, minuteAgo);
  // setting a file's times sets its change time to now, which the sweep counts too: the sweep runs two minutes later,
  // and the one being written now was written then
  const later = Date.now() + 2 * 60_000;
  fs.utimesSync(at(fresh), new Date(later), new Date(later));
  assert.equal(syncKind(fresh)?.when, 'local', 'sync never sends a temporary file');
  assert.equal(syncKind(`assets/cardLabel.json.moga-${dead}-a1b2.tmp`)?.when, 'local');
  assert.notEqual(syncKind('assets/x.2024.take1.tmp')?.when, 'local', "a person's file syncs");
  assert.ok(!history.tracked(p).includes(fresh), 'history never records a temporary file');
  // the first change in a process on the project sweeps them
  t.mock.timers.enable({ apis: ['Date'], now: later });
  await history.exclusive(p, () => undefined);
  t.mock.timers.reset();
  for (const f of old) assert.equal(fs.existsSync(at(f)), false, `${f} is swept`);
  assert.ok(fs.existsSync(at(fresh)), 'one being written now is left to its writer');
  assert.ok(fs.existsSync(at(kept)), "a running process's is left to it");
  for (const f of theirs) assert.ok(fs.existsSync(at(f)), `${f} is left alone`);
});

test("a file kept aside by a running operation of another process is not swept, though its body's time is old", () => {
  // a hard link to the file it replaces: its modification time is that file's, maybe days old, while it was made a
  // moment ago. The pid says nothing across containers, WSL or a shared folder: only its age keeps it
  const dir = jsonProject();
  const file = path.join(dir, 'assets', 'cardLabel.json');
  const hourAgo = new Date(Date.now() - 60 * 60_000);
  fs.utimesSync(file, hourAgo, hourAgo);
  const aside = `${file}.moga-${2 ** 22 + 7}-k3j9x.tmp`;
  fs.linkSync(file, aside);
  sweepTemps(dir);
  assert.ok(fs.existsSync(aside), 'an aside made a moment ago is left');
});

/** writeFileSync of a temporary file beside `name` fails once with a full disk, as writeFileAtomic meets it. */
function failTempOf(name: string) {
  const write = fs.writeFileSync;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (typeof f === 'string' && f.endsWith('.tmp') && path.basename(f).startsWith(name + '.')) {
      fs.writeFileSync = write;
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return (write as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.writeFileSync;
  return () => (fs.writeFileSync = write);
}

for (const locked of [true, false])
  test(`an operation whose second file's write meets a full disk puts back its first (${locked ? 'locked' : 'unlocked'})`, async () => {
    const dir = jsonProject();
    const p = createContext(dir).project;
    history.checkpoint(p);
    const at = (f: string) => path.join(dir, f);
    const read = (f: string) => fs.readFileSync(at(f), 'utf8');
    const was = { a: read('assets/cardLabel.json'), b: read('assets/ctaButton.json') };
    const heads = history.commits(p).length;
    const restore = failTempOf('ctaButton.json');
    const op = () =>
      history.around(p, who('put_asset'), () => {
        writeFileAtomic(at('assets/cardLabel.json'), '{"label":"first"}\n');
        writeFileAtomic(at('assets/ctaButton.json'), '{"label":"second"}\n');
      });
    try {
      await assert.rejects(locked ? history.exclusive(p, op) : op(), /ENOSPC/);
    } finally {
      restore();
    }
    assert.equal(read('assets/cardLabel.json'), was.a, 'the first file is put back');
    assert.equal(read('assets/ctaButton.json'), was.b);
    assert.equal(history.commits(p).length, heads, 'no commit');
    assert.notEqual(history.undoState(p).undo?.op, 'outside', 'nothing reads as changed outside MOGA');
  });

test("a commit that fails to flush cuts off only its own line, never another process's appended after it", () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const log = path.join(dir, 'history', 'commits.jsonl');
  const theirs = JSON.stringify({ ...history.head(p)!, id: 'zz-theirs', message: 'another process' }) + '\n';
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')), name: 'mine' }) + '\n');
  const sync = fs.fdatasyncSync;
  // an unlocked process (a conversation's turn) appends its line after this one, then this one's flush fails
  fs.fdatasyncSync = (() => {
    fs.fdatasyncSync = sync;
    fs.appendFileSync(log, theirs);
    throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
  }) as typeof fs.fdatasyncSync;
  try {
    assert.throws(() => history.record(p, { author: { kind: 'person' }, op: 'test', message: 'mine' }), /EIO/);
  } finally {
    fs.fdatasyncSync = sync;
  }
  assert.ok(fs.readFileSync(log, 'utf8').endsWith(theirs), "the other process's line is kept whole");
  assert.ok(history.commits(p).some((c) => c.id === 'zz-theirs'));
});

test('a commit cut short by a full disk is cut off again', () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const log = path.join(dir, 'history', 'commits.jsonl');
  const was = fs.readFileSync(log, 'utf8');
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')), name: 'mine' }) + '\n');
  const append = fs.appendFileSync;
  fs.appendFileSync = ((f: string, d: string) => {
    fs.appendFileSync = append;
    append(f, d.slice(0, 20));
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  }) as typeof fs.appendFileSync;
  try {
    assert.throws(() => history.record(p, { author: { kind: 'person' }, op: 'test', message: 'mine' }), /ENOSPC/);
  } finally {
    fs.appendFileSync = append;
  }
  assert.equal(fs.readFileSync(log, 'utf8'), was);
});

test('a commit naming a file in new folders flushes each folder up to the project before it', () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const file = path.join(dir, 'components', 'fresh', 'parts', 'a.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'export const a = 1;\n');
  const open = fs.openSync;
  const sync = fs.fsyncSync;
  const names = new Map<number, string>();
  const flushed: string[] = [];
  fs.openSync = ((f: fs.PathLike, ...rest: unknown[]) => {
    const fd = (open as (...a: unknown[]) => number)(f, ...rest);
    names.set(fd, String(f));
    return fd;
  }) as typeof fs.openSync;
  fs.fsyncSync = ((fd: number) => (flushed.push(names.get(fd)!), sync(fd))) as typeof fs.fsyncSync;
  try {
    assert.ok(history.record(p, { author: { kind: 'person' }, op: 'test', message: 'new folders' }));
  } finally {
    fs.openSync = open;
    fs.fsyncSync = sync;
  }
  for (const d of ['components/fresh/parts', 'components/fresh', 'components', '.'])
    assert.ok(flushed.includes(path.join(dir, d)), `${d} flushed: ${flushed.map((f) => path.relative(dir, f)).join(', ')}`);
});

test('a file an operation wrote that another writer rewrote in place with the same bytes is flushed at the commit', async () => {
  // writeFileAtomic flushed the body as its temporary file, so the commit flushes only its folder. In an unlocked turn
  // another writer that does not flush (an agent's Edit tool, an editor saving in place) may put the same bytes back
  // in place: the hash still matches, but a power cut can leave that file empty while the commit names it
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const open = fs.openSync;
  const sync = fs.fsyncSync;
  const names = new Map<number, string>();
  const flushed: string[] = [];
  fs.openSync = ((f: fs.PathLike, ...rest: unknown[]) => {
    const fd = (open as (...a: unknown[]) => number)(f, ...rest);
    names.set(fd, String(f));
    return fd;
  }) as typeof fs.openSync;
  fs.fsyncSync = ((fd: number) => (flushed.push(names.get(fd)!), sync(fd))) as typeof fs.fsyncSync;
  const body = (f: string) => JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), label: 'turn' }, null, 2) + '\n';
  const kept = path.join(dir, 'assets', 'cardLabel.json');
  const rewritten = path.join(dir, 'assets', 'ctaButton.json');
  const bodies = { kept: body(kept), rewritten: body(rewritten) };
  try {
    await history.around(p, who('chat_send'), async () => {
      writeFileAtomic(kept, bodies.kept);
      writeFileAtomic(rewritten, bodies.rewritten);
      // past the file system's clock tick, so the rewrite has its own mtime
      await new Promise((ok) => setTimeout(ok, 50));
      fs.writeFileSync(rewritten, bodies.rewritten);
    });
  } finally {
    fs.openSync = open;
    fs.fsyncSync = sync;
  }
  const c = history.commits(p).at(-1)!;
  assert.deepEqual(c.changes.map((ch) => ch.path).sort(), ['assets/cardLabel.json', 'assets/ctaButton.json']);
  assert.ok(flushed.includes(rewritten), `the file rewritten in place is flushed: ${flushed.map((f) => path.relative(dir, f)).join(', ')}`);
  assert.ok(!flushed.includes(kept), 'the file still as it was flushed before its rename is not flushed again');
  assert.ok(flushed.includes(path.dirname(kept)), 'its folder is');
});

/** Windows refusing every rename over a file another process holds open (EPERM), as an editor or a scanner does. */
function refuseRenames() {
  const rename = fs.renameSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    // a project's or the MOGA home's file; history's store is its own folder, which nothing else opens
    if (String(from).endsWith('.tmp') && !String(to).includes(`${path.sep}history${path.sep}`))
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    return rename(from, to);
  }) as typeof fs.renameSync;
  return () => (fs.renameSync = rename);
}

test('an operation whose rename Windows keeps refusing fails with the file as it was, never written in place', async () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const file = path.join(dir, 'assets', 'cardLabel.json');
  const was = fs.readFileSync(file, 'utf8');
  const inPlace: string[] = [];
  const write = fs.writeFileSync;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (f === file) inPlace.push(String(f));
    return (write as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.writeFileSync;
  const restore = refuseRenames();
  try {
    await assert.rejects(
      history.exclusive(p, () => history.around(p, who('put_asset'), () => writeFileAtomic(file, '{"label":"new"}\n'))),
      /EPERM/,
    );
  } finally {
    restore();
    fs.writeFileSync = write;
  }
  assert.deepEqual(inPlace, [], 'not written in place');
  assert.equal(fs.readFileSync(file, 'utf8'), was);
  assert.deepEqual(
    fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.tmp')),
    [],
  );
});

for (const locked of [true, false])
  test(`an operation that writes a file twice, its second rename refused, puts the file back as it was (${locked ? 'locked' : 'unlocked'})`, async () => {
    const dir = jsonProject();
    const p = createContext(dir).project;
    history.checkpoint(p);
    const file = path.join(dir, 'assets', 'cardLabel.json');
    const was = fs.readFileSync(file, 'utf8');
    const heads = history.commits(p).length;
    // Windows refuses only the second write's rename: the disk holds the first write's body when the operation fails
    const rename = fs.renameSync;
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (String(to) === file && fs.readFileSync(from, 'utf8') === '{"label":"again"}\n')
        throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      return rename(from, to);
    }) as typeof fs.renameSync;
    const op = () =>
      history.around(p, who('put_asset'), () => {
        writeFileAtomic(file, '{"label":"first"}\n');
        writeFileAtomic(file, '{"label":"again"}\n');
      });
    try {
      await assert.rejects(locked ? history.exclusive(p, op) : op(), /EPERM/);
    } finally {
      fs.renameSync = rename;
    }
    assert.equal(fs.readFileSync(file, 'utf8'), was, "the first write is put back with the operation's error");
    assert.equal(history.commits(p).length, heads, 'no commit');
    assert.deepEqual(
      fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.tmp')),
      [],
      'nothing is left aside',
    );
  });

test('a file kept aside goes back though Windows refuses its rename for a moment', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-aside-'));
  const file = path.join(dir, 'a.json');
  fs.writeFileSync(file, '{"was":1}\n');
  const before = setAside(file);
  // replaced as writeFileAtomic does, by a rename: the aside is a hard link to the body it had
  fs.writeFileSync(file + '.new', '{"now":2}\n');
  fs.renameSync(file + '.new', file);
  const rename = fs.renameSync;
  let refused = 0;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    // an editor or a scanner holding the file open: refused once, then free
    if (to === file && refused++ === 0) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    return rename(from, to);
  }) as typeof fs.renameSync;
  try {
    putAsideBack(file, before);
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{"was":1}\n');
  assert.deepEqual(fs.readdirSync(dir), ['a.json'], 'nothing is left aside');
});

for (const files of [1, 2])
  test(`undo and redo of ${files} file(s) go through though another program holds each open for a moment (Windows)`, async () => {
    const dir = jsonProject();
    const p = createContext(dir).project;
    history.checkpoint(p);
    const paths = ['assets/cardLabel.json', 'assets/brandNew.json'].slice(0, files).map((f) => path.join(dir, f));
    const now = () => paths.map((f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null));
    const was = now();
    await history.exclusive(p, () => history.around(p, who('put_asset'), () => paths.forEach((f) => writeFileAtomic(f, '{"label":"new"}\n'))));
    const edited = now();
    const rename = fs.renameSync;
    const refused = new Set<string>();
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (!refused.has(String(to))) {
        refused.add(String(to));
        throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      }
      return rename(from, to);
    }) as typeof fs.renameSync;
    try {
      history.undo(p, who('undo').author);
      assert.deepEqual(now(), was);
      history.redo(p, who('redo').author);
      assert.deepEqual(now(), edited);
    } finally {
      fs.renameSync = rename;
    }
    assert.ok(refused.has(paths[0]!), 'the rename over the file was refused');
  });

test('undo never writes over what the program that held the file open wrote to it meanwhile', async () => {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const file = path.join(dir, 'assets', 'cardLabel.json');
  await history.exclusive(p, () => history.around(p, who('put_asset'), () => writeFileAtomic(file, '{"label":"new"}\n')));
  const rename = fs.renameSync;
  let refused = false;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (to === file && !refused) {
      refused = true;
      fs.writeFileSync(file, '{"label":"theirs"}\n');
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    }
    return rename(from, to);
  }) as typeof fs.renameSync;
  try {
    assert.throws(() => history.undo(p, who('undo').author), /changed on disk/);
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{"label":"theirs"}\n');
});

for (const removed of [false, true])
  test(`an undo that fails part way never ${removed ? 'removes' : 'writes over'} what the program that held the file open wrote meanwhile`, async () => {
    const dir = jsonProject();
    const p = createContext(dir).project;
    history.checkpoint(p);
    const [first, second] = ['assets/cardLabel.json', 'assets/ctaButton.json'].map((f) => path.join(dir, f)) as [string, string];
    await history.exclusive(p, () =>
      history.around(p, who('put_asset'), () => {
        if (removed) fs.rmSync(first);
        else writeFileAtomic(first, '{"label":"new"}\n');
        writeFileAtomic(second, '{"label":"new"}\n');
      }),
    );
    const { renameSync: rename, rmSync: rm } = fs;
    let failed = false;
    let refused = 0;
    // another program has the first file open as the undo puts it back, and writes it
    const refuseOnce = (file: fs.PathLike) => {
      if (!failed || file !== first || refused++ > 0) return;
      fs.writeFileSync(first, '{"label":"theirs"}\n');
      throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    };
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (to === second) {
        failed = true;
        throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' });
      }
      refuseOnce(to);
      return rename(from, to);
    }) as typeof fs.renameSync;
    fs.rmSync = ((file: fs.PathLike, o?: fs.RmOptions) => {
      refuseOnce(file);
      return rm(file, o);
    }) as typeof fs.rmSync;
    try {
      assert.throws(() => history.undo(p, who('undo').author), /EIO/);
    } finally {
      fs.renameSync = rename;
      fs.rmSync = rm;
    }
    assert.equal(refused, 1, 'refused once, and left alone after');
    assert.equal(fs.readFileSync(first, 'utf8'), '{"label":"theirs"}\n');
  });

test('a settings file whose rename Windows keeps refusing, written in place and cut by a full disk, is put back as it was', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{"theme":"dark"}\n');
  const write = fs.writeFileSync;
  let cut = false;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, d: string, ...rest: unknown[]) => {
    if (f === file && !cut) {
      cut = true;
      (write as (...a: unknown[]) => void)(f, d.slice(0, 5), ...rest);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return (write as (...a: unknown[]) => void)(f, d, ...rest);
  }) as typeof fs.writeFileSync;
  const restore = refuseRenames();
  try {
    assert.throws(() => writeFileAtomic(file, '{"theme":"light","more":true}\n'), /ENOSPC/);
  } finally {
    restore();
    fs.writeFileSync = write;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{"theme":"dark"}\n');
});

/** The disk fills as the commit is appended: that append and every write after it fail with ENOSPC. */
function fillDiskAtCommit() {
  const append = fs.appendFileSync;
  const write = fs.writeFileSync;
  const writeSync = fs.writeSync;
  const full = () => Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  let filled = false;
  fs.appendFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (filled || (typeof f === 'string' && f.endsWith('commits.jsonl'))) {
      filled = true;
      throw full();
    }
    return (append as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.appendFileSync;
  fs.writeFileSync = ((...a: unknown[]) => {
    if (filled) throw full();
    return (write as (...a: unknown[]) => void)(...a);
  }) as typeof fs.writeFileSync;
  fs.writeSync = ((...a: unknown[]) => {
    if (filled) throw full();
    return (writeSync as (...a: unknown[]) => number)(...a);
  }) as typeof fs.writeSync;
  return () => {
    fs.appendFileSync = append;
    fs.writeFileSync = write;
    fs.writeSync = writeSync;
  };
}

for (const locked of [true, false])
  test(`a commit failing on a full disk puts the operation's files back with no new space (${locked ? 'locked' : 'unlocked'})`, async () => {
    const dir = jsonProject();
    const p = createContext(dir).project;
    history.checkpoint(p);
    const at = (f: string) => path.join(dir, f);
    const read = (f: string) => fs.readFileSync(at(f), 'utf8');
    const was = { a: read('assets/cardLabel.json'), b: read('assets/ctaButton.json') };
    const op = () =>
      history.around(p, who('put_asset'), () => {
        writeFileAtomic(at('assets/cardLabel.json'), '{"label":"first"}\n');
        writeFileAtomic(at('assets/cardLabel.json'), '{"label":"again"}\n');
        writeFileAtomic(at('assets/ctaButton.json'), '{"label":"second"}\n');
        writeFileAtomic(at('assets/brandNew.json'), '{"label":"new"}\n');
      });
    const restore = fillDiskAtCommit();
    let error: Error | undefined;
    try {
      await (locked ? history.exclusive(p, op) : op()).catch((e: Error) => (error = e));
    } finally {
      restore();
    }
    assert.match(String(error?.message), /ENOSPC/);
    assert.doesNotMatch(String(error?.message), /could not be put back/);
    assert.equal(read('assets/cardLabel.json'), was.a);
    assert.equal(read('assets/ctaButton.json'), was.b);
    assert.equal(fs.existsSync(at('assets/brandNew.json')), false);
    assert.deepEqual(
      fs.readdirSync(at('assets')).filter((n) => n.endsWith('.tmp')),
      [],
      'nothing is left aside',
    );
  });

test('a body written beside its file in a browser tab, whose process has no pid, is still known as MOGA’s temporary file', () => {
  // the web version's process is the polyfill's shim (web/vite.config.ts nodePolyfills), which has no pid
  const real = globalThis.process;
  const tab = new Proxy(real, { get: (t, k) => (k === 'pid' ? undefined : Reflect.get(t, k)) });
  let names: string[];
  globalThis.process = tab;
  try {
    names = [tempBeside('/moga/project/moga.json'), tempBeside('/moga/project/a.tsx')];
  } finally {
    globalThis.process = real;
  }
  for (const n of names) assert.match(n, ATOMIC_TEMP, n);
  // a number of the tab's own, the same for each, never a real process's 0
  assert.ok(tempPid(names[0]!) > 0);
  assert.equal(tempPid(names[0]!), tempPid(names[1]!));
  // and a process with a pid names its own
  assert.equal(tempPid(tempBeside('/x/moga.json')), process.pid);
});
