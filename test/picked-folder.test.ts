// Folders of the person's computer from a browser (studio/features/picked-folder.ts), against a folder in memory that
// can fail at any step: a project copied out is whole or not there, whatever step fails and whenever the tab closes, and
// what the folder held is left as it was.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { pickInPage, pickToWrite, writeProjectFolder } from '../studio/features/picked-folder.ts';
import { random } from './monkey/project.ts';

const fail = (name: string) => Object.assign(new Error(name), { name });
/** A folder as the File System Access API hands it over. `step` hears every change made to what is on disk. */
class Dir {
  kind = 'directory' as const;
  held = new Map<string, Dir | Doc>();
  name: string;
  step: () => void;
  constructor(name: string, step: () => void = () => {}) {
    this.name = name;
    this.step = step;
  }
  async *values() {
    yield* this.held.values();
  }
  async getDirectoryHandle(name: string, o?: { create: boolean }): Promise<Dir> {
    return this.entry(name, 'directory', () => new Dir(name, this.step), o) as Promise<Dir>;
  }
  async getFileHandle(name: string, o?: { create: boolean }): Promise<Doc> {
    return this.entry(name, 'file', () => new Doc(name, this.step), o) as Promise<Doc>;
  }
  private async entry(name: string, kind: string, make: () => Dir | Doc, o?: { create: boolean }) {
    const e = this.held.get(name);
    if (e && e.kind !== kind) throw fail('TypeMismatchError');
    if (e) return e;
    if (!o?.create) throw fail('NotFoundError');
    this.step();
    const made = make();
    this.held.set(name, made);
    return made;
  }
  async removeEntry(name: string) {
    this.held.delete(name);
  }
  /** Every file in it, by path. */
  files(at = ''): Record<string, string> {
    return Object.assign({}, ...[...this.held].map(([n, e]) => (e instanceof Dir ? e.files(`${at}${n}/`) : { [at + n]: e.text })));
  }
}
class Doc {
  kind = 'file' as const;
  text = '';
  name: string;
  step: () => void;
  constructor(name: string, step: () => void) {
    this.name = name;
    this.step = step;
  }
  async getFile() {
    return new File([this.text], this.name);
  }
  async createWritable() {
    let text = '';
    return {
      write: async (b: Uint8Array) => void (text += new TextDecoder().decode(b)),
      // what is written is on disk once it is closed, as browsers do it
      close: async () => {
        this.step();
        this.text = text;
      },
    };
  }
}
const pack = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)])));
const page = globalThis as { showDirectoryPicker?: unknown };
afterEach(() => void delete page.showDirectoryPicker);

test('a project copied into a picked folder is whole or not there, whatever step fails', async () => {
  let [whole, taken, failed] = [0, 0, 0];
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(seed);
    const files: Record<string, string> = { 'moga.json': `{"name":"film ${seed}"}` };
    for (let n = Math.floor(r() * 8); n > 0; n--) files[['compositions/', 'media/a/', ''][Math.floor(r() * 3)]! + `f${n}.tsx`] = `file ${n}`;
    let left = r() < 0.6 ? Math.floor(r() * 14) : Infinity;
    const into: Dir = new Dir('Videos', () => {
      // the tab may close at any step: a folder that reads as a project has all of its files
      const copy = into.held.get('film');
      if (copy instanceof Dir && !before.film && copy.files()['moga.json']) assert.deepEqual(copy.files(), files, `seed ${seed}`);
      if (left-- <= 0) throw fail('QuotaExceededError');
    });
    into.held.set('other.txt', Object.assign(new Doc('other.txt', () => {}), { text: 'mine' }));
    const before = { film: r() < 0.2 };
    if (before.film) into.held.set('film', r() < 0.5 ? new Dir('film') : new Doc('film', () => {}));
    const was = into.files();
    const done = await writeProjectFolder(into as never, 'film', pack(files)).catch((e: Error) => e.name);
    if (done === true) {
      whole++;
      assert.deepEqual((into.held.get('film') as Dir).files(), files, `seed ${seed}`);
    } else {
      if (done === false) taken++;
      else {
        failed++;
        assert.equal(done, 'QuotaExceededError');
      }
      assert.equal(done === false, before.film, `seed ${seed}`);
      assert.equal(into.held.has('film'), before.film, `seed ${seed}`);
      assert.deepEqual(into.files(), was, `seed ${seed}`);
    }
    assert.equal(into.files()['other.txt'], 'mine');
  }
  assert.ok(whole > 20 && taken > 10 && failed > 20, `${whole} whole, ${taken} taken, ${failed} failed`);
});

test('a picked folder is read by what is kept, and a cancelled picker is nothing picked', async () => {
  const root = new Dir('film');
  for (const rel of ['moga.json', 'compositions/main.tsx', 'out/main.mp4', 'node_modules/a/i.js']) {
    const parts = rel.split('/');
    let d = root;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    (await d.getFileHandle(parts.at(-1)!, { create: true })).text = rel;
  }
  page.showDirectoryPicker = async () => root;
  const picked = await pickInPage('moga-project');
  assert.deepEqual([picked!.name, picked!.files.map((f) => f.rel)], ['film', ['moga.json', 'compositions/main.tsx']]);
  page.showDirectoryPicker = async () => {
    throw fail('AbortError');
  };
  assert.deepEqual([await pickInPage('moga-project'), await pickToWrite()], [null, null]);
});
