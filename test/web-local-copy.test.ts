// What of the web tab's projects is in browser storage and what is only in the tab (#2046): web/src/local-copy.ts,
// which store.ts tells of each write storage takes or refuses, and web/src/leave-guard.ts, the page's side that asks
// before the tab closes and keeps the mark of what was stored. A fake origin private file system (OPFS) with a quota
// stands in for the browser's: past its quota a new folder or file throws QuotaExceededError, as Chromium's does
// (test/web-storage-full.test.ts measures the real one); emptying it is the browser reclaiming the site's storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Local, SENTINEL } from '../web/src/local-copy.ts';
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
  local.writing(true);
  assert.equal(local.unsaved(), true);
  // nothing is stored, so there is no mark of stored projects to keep for the next start
  local.marks = () => [{ name: 'Mine' }];
  local.started();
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

test('a write still on its way to storage is not said in the status, but the page asks before the tab closes', () => {
  const local = new Local();
  local.writing(true);
  assert.deepEqual(local.copy('/moga/project'), { state: 'stored' });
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

test('storage emptied under the open tab: the mirror sees its mark gone', async () => {
  const local = new Local();
  const top = origin(100);
  const root = (await local.open(async () => top as unknown as FileSystemDirectoryHandle, 'moga'))!;
  await root.getFileHandle(SENTINEL, { create: true });
  assert.equal(await local.emptied(root), false);
  top.empty();
  const again = await top.getDirectoryHandle('moga', { create: true });
  assert.equal(await local.emptied(again), true);
  // the projects only storage held (not read into memory yet) are said as lost
  local.lose([{ name: 'Unopened' }]);
  assert.deepEqual(local.copy('/moga/project').lost, [{ name: 'Unopened' }]);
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
