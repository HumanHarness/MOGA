// What of the web tab's projects is in browser storage and what is only in the tab (#2046): web/src/local-copy.ts,
// which store.ts tells of each write storage takes or refuses, and web/src/leave-guard.ts, the page's side that asks
// before the tab closes and keeps the mark of what was stored. A fake origin private file system (OPFS) with a quota
// stands in for the browser's: past its quota a new folder or file throws QuotaExceededError, as Chromium's does
// (test/web-storage-full.test.ts measures the real one); emptying it is the browser reclaiming the site's storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Local } from '../web/src/local-copy.ts';
import { trackMirror } from '../web/src/mirror-progress.ts';
import { mirrorQueue } from '../web/src/mirror-queue.ts';
import type { Changes } from '../web/src/acknowledge.ts';
import { LOOK_EVERY, removedFolders, SENTINEL, Sentinel, standIns, startAlone, writtenIn } from '../web/src/storage-loss.ts';
import { KEPT_KEY, leaveGuard } from '../web/src/leave-guard.ts';

/** A fake OPFS folder: folders and files by name, every entry and byte counted against one quota. */
class FakeDir {
  kind = 'directory' as const;
  entries = new Map<string, FakeDir | FakeFile>();
  readonly name: string;
  readonly space: { used: number; quota: number };
  constructor(name: string, space: { used: number; quota: number }) {
    this.name = name;
    this.space = space;
  }
  private spend(n: number) {
    if (this.space.used + n > this.space.quota) throw new DOMException('the origin would exceed its storage quota', 'QuotaExceededError');
    this.space.used += n;
  }
  async getDirectoryHandle(name: string, o: { create?: boolean } = {}) {
    const e = this.entries.get(name);
    if (e instanceof FakeDir) return e as unknown as FileSystemDirectoryHandle;
    if (e || !o.create) throw new DOMException(`${name} not found`, e ? 'TypeMismatchError' : 'NotFoundError');
    this.spend(1);
    const d = new FakeDir(name, this.space);
    this.entries.set(name, d);
    return d as unknown as FileSystemDirectoryHandle;
  }
  async getFileHandle(name: string, o: { create?: boolean } = {}) {
    const e = this.entries.get(name);
    if (e instanceof FakeFile) return e as unknown as FileSystemFileHandle;
    if (e || !o.create) throw new DOMException(`${name} not found`, e ? 'TypeMismatchError' : 'NotFoundError');
    this.spend(1);
    const f = new FakeFile(name);
    this.entries.set(name, f);
    return f as unknown as FileSystemFileHandle;
  }
  /** The browser reclaims the site's storage: every entry goes. */
  empty() {
    this.entries.clear();
    this.space.used = 0;
  }
}
class FakeFile {
  kind = 'file' as const;
  bytes = new Uint8Array();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  async getFile() {
    return new Blob([this.bytes as unknown as ArrayBuffer]);
  }
}
/** Writes a file at a path under a fake folder, its folders made. */
async function write(root: FileSystemDirectoryHandle, rel: string, text: string) {
  let d = root;
  const parts = rel.split('/');
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const f = (await d.getFileHandle(parts.at(-1)!, { create: true })) as unknown as FakeFile;
  f.bytes = new TextEncoder().encode(text);
}
const origin = (quota: number) => new FakeDir('', { used: 0, quota });

test('no room for the tab’s folder at the start: the tab opens no storage, runs in memory and says nothing of it is stored', async () => {
  const local = new Local();
  const top = origin(0);
  const root = await local.open(async () => top as unknown as FileSystemDirectoryHandle, 'moga');
  assert.equal(root, null, 'no folder: the tab starts in memory');
  assert.equal(local.memory, 'QuotaExceededError');
  assert.deepEqual(local.copy('/moga/project'), { state: 'memory', why: 'QuotaExceededError' });
  // the empty project it starts with is nothing to lose; the first change made in it is
  assert.equal(local.unsaved(), false);
  local.marks = () => [{ name: 'Mine' }];
  local.started();
  local.writing(true);
  assert.equal(local.unsaved(), true);
  // nothing is stored, so there is no mark of stored projects to keep for the next start
  assert.equal(local.mark(), undefined);
});

test('storage opens with room: the tab’s folder is there and nothing is said', async () => {
  const local = new Local();
  const top = origin(100);
  const root = await local.open(async () => top as unknown as FileSystemDirectoryHandle, 'moga');
  assert.ok(root);
  assert.equal(local.memory, null);
  assert.deepEqual(local.copy('/moga/project'), { state: 'stored' });
  assert.equal(local.unsaved(), false);
});

test('a write storage refused: the project says which files are only in this tab until a later write stores them', () => {
  const local = new Local();
  const full = new DOMException('full', 'QuotaExceededError');
  local.refuse('/moga/project/compositions/intro.tsx', full);
  local.refuse('/moga/home/.moga/projects/other/moga.json', full);
  assert.deepEqual(local.copy('/moga/project'), { state: 'unsaved', files: ['compositions/intro.tsx'], elsewhere: 1 });
  assert.deepEqual(local.copy('/moga/home/.moga/projects/other'), { state: 'unsaved', files: ['moga.json'], elsewhere: 1 });
  assert.equal(local.unsaved(), true, 'the page asks before the tab closes');
  local.stored('/moga/project/compositions/intro.tsx');
  local.stored('/moga/home/.moga/projects/other');
  assert.deepEqual(local.copy('/moga/project'), { state: 'stored' });
  assert.equal(local.unsaved(), false);
});

test('a write on its way says since when: the same while it lasts, another for the next one', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const local = new Local();
  const since = () => local.copy('/moga/project').since;
  local.writing(true);
  const first = since();
  t.mock.timers.tick(700);
  local.writing(true);
  assert.equal(since(), first, 'one long wait');
  local.writing(false);
  assert.equal(since(), undefined);
  t.mock.timers.tick(300);
  local.writing(true);
  assert.notEqual(since(), first, 'another write');
});

test('a write still on its way to storage is pending in the status, but the page asks before the tab closes', () => {
  const local = new Local();
  local.writing(true);
  const one = local.copy('/moga/project');
  assert.equal(one.state, 'pending');
  assert.equal(local.unsaved(), true);
  local.writing(false);
  assert.equal(local.unsaved(), false);
});

test('the page hears only when what it would say changes, with the mark of the projects storage keeps', () => {
  const local = new Local();
  local.marks = () => [{ name: 'Mine', room: 'pj1' }, { name: 'Other' }];
  const heard: unknown[] = [];
  local.onChange((h) => heard.push(h));
  // while the start reads storage the projects are only partly known: no mark yet
  local.writing(true);
  local.writing(false);
  assert.deepEqual(heard, [{ unsaved: true }, { unsaved: false }]);
  heard.length = 0;
  local.started();
  local.writing(true);
  local.writing(true);
  local.writing(false);
  local.mirrored(['/moga/project/compositions/a.tsx']);
  assert.deepEqual(heard, [
    { unsaved: false, kept: JSON.stringify({ projects: [{ name: 'Mine', room: 'pj1' }, { name: 'Other' }] }) },
    { unsaved: true, kept: JSON.stringify({ projects: [{ name: 'Mine', room: 'pj1' }, { name: 'Other' }] }) },
    { unsaved: false, kept: JSON.stringify({ projects: [{ name: 'Mine', room: 'pj1' }, { name: 'Other' }] }) },
  ]);
  // a project's moga.json written (made, renamed, linked to a room) is a mark to keep again
  local.marks = () => [{ name: 'Mine', room: 'pj1' }];
  local.mirrored(['/moga/home/.moga/projects/other/moga.json']);
  assert.equal(heard.length, 4);
  // so are a project removed and a project linked to a room
  local.marks = () => [];
  local.mirrored(['/moga/home/.moga/projects/other']);
  assert.equal(heard.length, 5);
  local.marks = () => [{ name: 'Mine', room: 'pj2' }];
  local.mirrored(['/moga/home/.moga/sync/rooms.json']);
  assert.equal(heard.length, 6);
});

test('storage emptied between visits: the start says which projects went, and which the cloud still has', () => {
  const kept = JSON.stringify({ projects: [{ name: 'Film', room: 'pj1' }, { name: 'Draft' }] });
  const local = new Local();
  assert.deepEqual(local.lostAtStart(kept, false), [{ name: 'Film', room: 'pj1' }, { name: 'Draft' }]);
  assert.deepEqual(local.copy('/moga/project'), { state: 'stored', lost: [{ name: 'Film', room: 'pj1' }, { name: 'Draft' }] });
  // storage that still holds projects lost nothing (one deleted on purpose is gone from the mark already)
  assert.deepEqual(new Local().lostAtStart(kept, true), []);
  // a first visit has no mark; a mark that does not read is no loss either
  assert.deepEqual(new Local().lostAtStart(null, false), []);
  assert.deepEqual(new Local().lostAtStart('{', false), []);
});

test('in memory, what the start writes is not a change: only one made after it makes the page ask before closing', async () => {
  const local = new Local();
  assert.equal(await local.open(async () => origin(0) as unknown as FileSystemDirectoryHandle, 'moga'), null);
  // boot's empty start project, then start()'s own writes (the project listed, recents) before it is started
  local.writing(true);
  local.writing(false);
  local.writing(true);
  local.started();
  assert.equal(local.unsaved(), false, 'nothing the person made: closing asks nothing');
  local.writing(false);
  assert.equal(local.unsaved(), false);
  local.writing(true);
  assert.equal(local.unsaved(), true, 'a change after the start is only in memory');
});

/** A tab's folder in a fake OPFS, and a tab's generation keeper writing to it. */
async function folder(quota = 100) {
  const top = origin(quota);
  const root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  return { top, root };
}
let ids = 0;
const tab = () => new Sentinel(() => `g${++ids}`);
const writer = (root: FileSystemDirectoryHandle) => (data: Uint8Array) => write(root, SENTINEL, new TextDecoder().decode(data));

test('storage emptied under the open tab: the mirror sees its generation gone, writes a new one, and tells the others', async () => {
  let { top, root } = await folder();
  const a = tab();
  assert.equal(await a.keep(root, 'start', writer(root)), true, 'the first tab writes a generation');
  assert.equal(await a.look(root), 'kept');
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  assert.equal(await a.look(root), 'emptied');
  const was = a.gen;
  assert.equal(await a.keep(root, 'repair', writer(root)), true, 'a new generation, told to the other tabs');
  assert.notEqual(a.gen, was);
  assert.equal(await a.look(root), 'kept');
});

test('a tab with nothing to write still looks every LOOK_EVERY, so storage emptied under an idle tab is found', async () => {
  let { top, root } = await folder();
  let now = 0;
  const a = new Sentinel(
    () => `g${++ids}`,
    () => now,
  );
  await a.keep(root, 'start', writer(root));
  assert.equal(await a.look(root), 'kept');
  now += LOOK_EVERY - 1;
  assert.equal(a.idle(), false, 'not yet: the mirror returns at once');
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  now += 1;
  assert.equal(a.idle(), true, 'the idle mirror looks');
  assert.equal(await a.look(root), 'emptied');
  assert.equal(a.idle(), false, 'and waits again from that look');
});

test('a second tab sees an emptied storage the first tab already wrote back: the generation changed', async () => {
  let { top, root } = await folder();
  const a = tab();
  const b = tab();
  await a.keep(root, 'start', writer(root));
  // the second tab starts on the same storage: it takes the generation there
  assert.equal(await b.keep(root, 'start', writer(root)), false);
  assert.equal(b.gen, a.gen);
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  assert.equal(await a.look(root), 'emptied');
  await a.keep(root, 'repair', writer(root));
  // the mirror's own file is there again: a check that it exists (the code before) found nothing wrong here
  assert.ok(await root.getFileHandle(SENTINEL));
  assert.equal(await b.look(root), 'repaired', 'the second tab writes its memory back too');
  assert.equal(await b.keep(root, 'repair', writer(root)), false, 'and takes the first tab’s generation, never a third');
  assert.equal(b.gen, a.gen);
  assert.equal(await a.look(root), 'kept', 'so the first tab does not write everything again in turn');
});

test('a tab started afresh on the emptied storage: the tab that holds the projects writes them over its empty start', async () => {
  let { top, root } = await folder();
  const a = tab();
  await a.keep(root, 'start', writer(root));
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  const c = tab();
  await c.keep(root, 'start', writer(root));
  assert.equal(await a.look(root), 'restarted');
});

test('a tab that writes its memory over another tab’s fresh start writes a new generation, so a third tab merges onto it', async () => {
  let { top, root } = await folder();
  const a = tab();
  const b = tab();
  await a.keep(root, 'start', writer(root));
  await b.keep(root, 'start', writer(root));
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  const c = tab();
  await c.keep(root, 'start', writer(root));
  assert.equal(await a.look(root), 'restarted');
  // the first tab's files win over the fresh start; the new generation is told, so the others look at once
  assert.equal(await a.keep(root, 'repair', writer(root)), true, 'a generation of its own, told to the others');
  assert.ok(a.gen?.startsWith('repair:'));
  assert.notEqual(a.gen, c.gen);
  // the second tab, with the same old generation, merges onto the first's write-back rather than overwriting it
  assert.equal(await b.look(root), 'repaired');
  assert.equal(await b.keep(root, 'repair', writer(root)), false);
  assert.equal(b.gen, a.gen);
  // and so does the tab that started afresh: its empty start was written over
  assert.equal(await c.look(root), 'repaired');
  assert.equal(await a.look(root), 'kept');
});

test('two tabs starting at once on storage with no generation take one, as the start reads and writes it alone', async () => {
  /** One tab's start: reads the generation storage holds, then writes one when there is none. */
  const start = (root: FileSystemDirectoryHandle, lock: <T>(fn: () => Promise<T>) => Promise<T>) => {
    const s = tab();
    const read = async () => {
      const f = (root as unknown as FakeDir).entries.get(SENTINEL) as FakeFile | undefined;
      await new Promise((r) => setTimeout(r, 1));
      s.gen = f ? new TextDecoder().decode(f.bytes) || null : null;
    };
    // a write takes a while, as storage's does
    const slow = async (data: Uint8Array) => {
      await new Promise((r) => setTimeout(r, 1));
      await writer(root)(data);
    };
    return startAlone(lock, s, read, async () => void (await s.keep(root, 'start', slow))).then(() => s);
  };
  // without the origin's lock both read none and write two generations: each takes the other's for storage emptied
  const loose = (await folder()).root;
  const [x, y] = await Promise.all([start(loose, (fn) => fn()), start(loose, (fn) => fn())]);
  assert.notEqual(x.gen, y.gen, 'the race the lock is for');
  // the origin's lock (navigator.locks in tabs.ts alone): one at a time
  let queue: Promise<unknown> = Promise.resolve();
  const alone = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };
  const root = (await folder()).root;
  const [a, b] = await Promise.all([start(root, alone), start(root, alone)]);
  assert.ok(a.gen);
  assert.equal(a.gen, b.gen);
  assert.equal(await a.look(root), 'kept');
  assert.equal(await b.look(root), 'kept');
});

test('a start writes a start: generation only on storage it read empty, a first: one over projects already there', async () => {
  const lock = <T>(fn: () => Promise<T>) => fn();
  const start = async (root: FileSystemDirectoryHandle) => {
    const s = tab();
    // what the start read: whether storage held any file (store.ts readStart)
    const read = async () => ({ empty: !(root as unknown as FakeDir).entries.size });
    await startAlone(lock, s, read, async ({ empty }) => void (await s.keep(root, empty ? 'start' : 'first', writer(root))));
    return s;
  };
  assert.match(String((await start((await folder()).root)).gen), /^start:/);
  const { root } = await folder();
  await write(root, 'project/moga.json', '{"name":"Film"}');
  // storage was full at an earlier start: its projects are there, its generation never was
  assert.match(String((await start(root)).gen), /^first:/);
});

test('storage full at the start (no generation written): a file storage held, gone, is an emptied storage', async () => {
  let { top, root } = await folder();
  await write(root, 'project/moga.json', '{"name":"Film"}');
  const a = tab();
  assert.equal(a.gen, null);
  assert.equal(await a.look(root, ['project/moga.json']), 'kept');
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  assert.equal(await a.look(root, ['project/moga.json']), 'emptied');
  // with nothing it knows storage held, there is nothing it could have lost
  assert.equal(await a.look(root, []), 'kept');
});

test('a tab with no generation, told of a new one, writes its memory back: storage was emptied and another tab wrote its own', async () => {
  let { top, root } = await folder();
  await write(root, 'project/moga.json', '{"name":"Film"}');
  // storage was full at this tab's start: its generation was never written
  const a = tab();
  const b = tab();
  await b.keep(root, 'start', writer(root));
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  assert.equal(await b.look(root), 'emptied');
  // the other tab writes its memory back, the start project's moga.json with it, and a new generation it tells
  await write(root, 'project/moga.json', '{"name":"Film"}');
  await b.keep(root, 'repair', writer(root));
  // the file this tab knows storage held is there again: alone, it would find nothing wrong
  assert.equal(await a.look(root, ['project/moga.json']), 'kept');
  a.told();
  assert.equal(await a.look(root, ['project/moga.json']), 'repaired', 'its own projects merge onto the other tab’s write-back');
  assert.equal(await a.keep(root, 'repair', writer(root)), false);
  assert.equal(a.gen, b.gen);
  // told once: the next look is an ordinary one
  assert.equal(await a.look(root, ['project/moga.json']), 'kept');
});

test('a tab with no generation told of a fresh start on emptied storage writes its memory over it, and takes a first one', async () => {
  let { top, root } = await folder();
  await write(root, 'project/moga.json', '{"name":"Film"}');
  // storage was full at this tab's start: its generation was never written
  const a = tab();
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  // a third tab starts on the emptied storage, which it read empty: a start: generation, told
  const c = tab();
  assert.equal(await c.keep(root, 'start', writer(root)), true);
  assert.ok(c.gen?.startsWith('start:'));
  // its empty start project is there: the file this tab knows of tells it nothing
  await write(root, 'project/moga.json', '{"name":"Untitled"}');
  a.told();
  assert.equal(await a.look(root, ['project/moga.json']), 'restarted', 'its projects win over the empty start');
  assert.equal(a.due('restarted', true), 'repair');
  assert.equal(await a.keep(root, 'repair', writer(root)), true, 'a generation of its own, so the new tab merges onto it');
  assert.equal(await c.look(root), 'repaired');
  // a first generation (written by a tab that had none, or by a start that found projects there) emptied nothing
  const { root: other } = await folder();
  await write(other, 'project/moga.json', '{"name":"Film"}');
  const d = tab();
  const e = tab();
  assert.equal(await d.keep(other, 'first', writer(other)), true);
  e.told();
  assert.equal(await e.look(other, ['project/moga.json']), 'kept');
  assert.equal(e.gen, d.gen);
  // a tab with a generation that finds another tab's first one there merges onto it, without a new one
  const f = tab();
  f.gen = 'start:old';
  assert.equal(await f.look(other), 'repaired');
  assert.equal(await f.keep(other, 'repair', writer(other)), false);
  assert.equal(f.gen, d.gen);
});

test('two tabs with no generation: the first to write one once storage has room tells, and the other keeps its edit', async () => {
  const { root } = await folder();
  await write(root, 'project/moga.json', '{"name":"Film"}');
  // storage was full at both tabs' starts: neither generation was written
  const a = tab();
  const b = tab();
  // a mirrors an edit, and with room again writes the first generation and tells
  assert.equal(a.due('kept', true), 'first');
  assert.equal(await a.keep(root, 'first', writer(root)), true);
  assert.ok(a.gen?.startsWith('first:'), 'not a start: one, which would read as a fresh start on emptied storage');
  // b is told: nothing was emptied, so it takes a's generation rather than write its whole memory over a's edit
  b.told();
  assert.equal(await b.look(root, ['project/moga.json']), 'kept');
  assert.equal(b.gen, a.gen);
  assert.equal(b.due('kept', false), null, 'nothing to write back');
  // so a never sees a write-back to merge its edit onto (which, with nothing agreed, would keep b's older copy)
  assert.equal(await a.look(root, ['project/moga.json']), 'kept');
});

test('a write-back whose new generation storage refused writes a new one at the next mirror, never taking the fresh start', async () => {
  let { top, root } = await folder();
  const a = tab();
  await a.keep(root, 'start', writer(root));
  top.empty();
  root = (await top.getDirectoryHandle('moga', { create: true })) as unknown as FileSystemDirectoryHandle;
  const c = tab();
  await c.keep(root, 'start', writer(root));
  assert.equal(await a.look(root), 'restarted');
  assert.equal(a.due('restarted', true), 'repair');
  const refuse = async () => {
    throw new DOMException('the origin would exceed its storage quota', 'QuotaExceededError');
  };
  await assert.rejects(a.keep(root, 'repair', refuse));
  assert.equal(a.gen, null);
  // the next mirror: its files are written; the generation it owes is still a new one of its own
  assert.equal(await a.look(root), 'kept');
  assert.equal(a.due('kept', true), 'repair');
  assert.equal(await a.keep(root, 'repair', writer(root)), true);
  assert.match(String(a.gen), /^repair:/);
  assert.notEqual(a.gen, c.gen);
  assert.equal(a.due('kept', true), null, 'written: owed no more');
  // the tab that started afresh merges onto it
  assert.equal(await c.look(root), 'repaired');
});

test('projects lost under the open tab may be open in another tab: said as such, and taken back when one writes them', () => {
  const local = new Local();
  local.lose([
    { name: 'Unopened', maybeOpen: true, dir: '/moga/home/.moga/projects/u' },
    { name: 'Synced', room: 'pj1', dir: '/moga/home/.moga/projects/s' },
  ]);
  assert.deepEqual(local.copy('/moga/project').lost, [
    { name: 'Unopened', maybeOpen: true },
    { name: 'Synced', room: 'pj1' },
  ]);
  // another tab had it open and wrote it back
  local.found('/moga/home/.moga/projects/u');
  assert.deepEqual(local.copy('/moga/project').lost, [{ name: 'Synced', room: 'pj1' }]);
});

test('media read from storage when storage was emptied: read again where another tab wrote it back, left in the cloud, or dropped', async () => {
  const dropped: string[] = [];
  const r = await standIns(['/m/a.mp4', '/m/b.mp4', '/m/c.mp4'], {
    stored: async (f) => f === '/m/a.mp4',
    cloud: async (f) => f === '/m/b.mp4',
    drop: (f) => void dropped.push(f),
  });
  assert.deepEqual(r, { stored: ['/m/a.mp4'], cloud: ['/m/b.mp4'], gone: ['/m/c.mp4'] });
  assert.deepEqual(dropped, ['/m/c.mp4'], 'only the one nothing has is dropped from memory');
});

test('a project another tab deleted leaves this tab’s memory too, unless this tab wrote in it since', async () => {
  const P = '/moga/home/.moga/projects';
  const held = new Set([`${P}/gone`, `${P}/edited`, `${P}/kept`]);
  const gone = await removedFolders([`${P}/gone`, `${P}/edited`, `${P}/kept`, `${P}/kept/moga.json`, `${P}/other`], {
    holds: (abs) => held.has(abs),
    stored: async (abs) => abs === `${P}/kept`,
    changed: (abs) => abs === `${P}/edited`,
  });
  assert.deepEqual(gone, [`${P}/gone`]);
});

test('a project another tab deleted stays in this tab while a write of it storage refused waits here', async () => {
  const P = '/moga/home/.moga/projects';
  const local = new Local();
  const full = new DOMException('full', 'QuotaExceededError');
  // tried again by the next mirror (failures, back in touched), parked after TRIES failures (out of touched), or
  // refused and still said as only in this tab
  const touched = new Set([`${P}/retried/a.tsx`]);
  const parked = new Set([`${P}/parked/b.tsx`]);
  const failures = new Map([[`${P}/failing/c.tsx`, 1]]);
  local.refuse(`${P}/refused/d.tsx`, full);
  local.refuse(`${P}/parked/b.tsx`, full);
  const held = ['retried', 'parked', 'failing', 'refused', 'gone'].map((n) => `${P}/${n}`);
  const gone = await removedFolders(held, {
    holds: () => true,
    stored: async () => false,
    changed: (abs) => writtenIn(abs, touched, parked, failures.keys()) || local.refusedIn(abs),
  });
  assert.deepEqual(gone, [`${P}/gone`], 'a change only here is never dropped quietly');
  // a folder let go takes what was refused in it out of what the page asks about
  local.refuse(`${P}/gone/e.tsx`, new Error('held'));
  assert.equal(local.refusedIn(`${P}/gone`), true);
  local.stored(`${P}/gone`);
  assert.equal(local.refusedIn(`${P}/gone`), false);
  assert.equal(local.refusedIn(`${P}/go`), false, 'a folder, not a prefix of a name');
});

/** The page: its beforeunload listener, and localStorage. */
function page(mark: string | null = null) {
  const data = new Map<string, string>(mark === null ? [] : [[KEPT_KEY, mark]]);
  let leave: ((e: { preventDefault(): void; returnValue: unknown }) => void) | undefined;
  const guard = leaveGuard({
    on: (type, f) => {
      assert.equal(type, 'beforeunload');
      leave = f;
    },
    store: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
  });
  const close = () => {
    let asked = false;
    const e = {
      preventDefault: () => void (asked = true),
      returnValue: undefined as unknown,
    };
    leave!(e);
    return asked && e.returnValue === '';
  };
  return { guard, close, data };
}

test('the page asks before the tab closes while a change is only in the tab, and keeps the mark for the next start', () => {
  const { guard, close, data } = page('{"projects":[]}');
  assert.equal(guard.kept(), '{"projects":[]}', 'the last visit’s mark goes to the engine at the start');
  assert.equal(close(), false);
  guard.hear({ unsaved: true, kept: '{"projects":[{"name":"Mine"}]}' });
  assert.equal(close(), true);
  assert.equal(data.get(KEPT_KEY), '{"projects":[{"name":"Mine"}]}');
  guard.hear({ unsaved: false });
  assert.equal(close(), false);
  // a tab in memory sends no mark: the last one stays
  assert.equal(data.get(KEPT_KEY), '{"projects":[{"name":"Mine"}]}');
});

test('successive page listeners stop receiving storage changes when released', () => {
  const local = new Local();
  let calls = 0;
  for (let i = 0; i < 24; i++) {
    const stop = local.onChange(() => calls++);
    local.writing(true);
    local.writing(false);
    assert.equal(calls, 2 * (i + 1));
    stop();
    local.writing(true);
    local.writing(false);
    assert.equal(calls, 2 * (i + 1));
  }
});

test('removing the history lock settles its owner but cannot acknowledge a later recreation', async () => {
  const lock = '/moga/project/history/lock';
  const owner = lock + '/owner';
  const written = new Set<(p: string) => void>();
  const queue = mirrorQueue(
    (run) => run(),
    async () => async () => {},
    () => {},
  );
  const progress = trackMirror(
    '/moga',
    new Local(),
    written,
    new Set(),
    () => 'project',
    queue,
    () => false,
    () => true,
  );
  const changes: Changes = new Map();
  const stop = progress.mirror.capture(changes);
  const note = (p: string) => written.forEach((f) => f(p));
  note(owner);
  note(lock);
  const first = progress.version();
  const completed = new Set([lock]);
  progress.removed(lock, completed);
  progress.complete(completed, first);
  const signal = new AbortController().signal;
  assert.equal(await progress.mirror.confirm(changes, signal), true);
  note(owner);
  progress.removed(lock, completed);
  progress.complete(completed, first);
  assert.equal(await progress.mirror.confirm(changes, signal), false);
  progress.complete(new Set([owner]), progress.version());
  stop();
  assert.equal(await progress.mirror.confirm(changes, signal), true);
});
