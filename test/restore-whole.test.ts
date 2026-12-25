// Files changed outside MOGA that do not parse, taken back (ops/history-whole.ts): each gets its last version that
// parses and nothing else changes; and what the Studio's one notice speaks of meanwhile (studio/features/outside-trouble.ts).
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FORMAT } from '../core/format-version.ts';
import type { OutsideTrouble } from '../core/history.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { ProjectWatch, SETTLE_MS } from '../ops/project-watch.ts';
import { registry } from '../ops/registry.ts';
import { closed, goneBack, heard, nothingSaid, showing } from '../studio/features/outside-trouble.ts';
import { project } from './live-room.ts';

const SHOT = 'compositions/shot.tsx';
const OTHER = 'compositions/other.tsx';
const CARD = 'assets/card.json';
const comp = (id: string, text: string) =>
  `export default (\n  <Composition id="${id}" width={100} height={100} fps={30} duration={1}>\n    <Text id="title" text="${text}" />\n  </Composition>\n);\n`;
const cut = (text: string) => text.slice(0, Math.floor(text.length / 2));
const CONFIG = JSON.stringify({ name: 'Whole', format: FORMAT }, null, 2) + '\n';
const ASSET = JSON.stringify({ type: 'text', props: { text: 'card' } }, null, 2) + '\n';

/** A project with a commit behind it, a watch stepped by hand, and the operation as the Studio calls it. */
async function open(t: TestContext) {
  const dir = project({ 'moga.json': CONFIG, [SHOT]: comp('shot', 'one'), [OTHER]: comp('other', 'one'), [CARD]: ASSET });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = { ...createContext(dir), surface: 'http' as const };
  t.after(() => ctx.renderer.close());
  history.checkpoint(ctx.project);
  let now = 1_000_000;
  const w = new ProjectWatch(dir, { now: () => now, follow: false });
  t.after(() => w.stop());
  const look = async (ms: number) => {
    now += ms;
    w.look(true);
    await w.idle();
    await Promise.resolve();
  };
  return {
    w,
    /** Written in one go by a program that is not MOGA, and taken as one commit. */
    async outside(files: Record<string, string>) {
      const n = history.commits(ctx.project).length;
      for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
      for (let i = 0; i < 4; i++) await look(SETTLE_MS);
      assert.equal(history.commits(ctx.project).length, n + 1, 'one commit holds them');
    },
    look: () => look(SETTLE_MS),
    read: (f: string) => fs.readFileSync(path.join(dir, f), 'utf8'),
    run: (name: string, input: object = {}) => registry.run(name, input, ctx) as Promise<any>,
    commits: () => history.commits(ctx.project),
  };
}

test('only the file that does not parse goes back: a good change in the same commit stays', async (t) => {
  const x = await open(t);
  await x.outside({ [SHOT]: cut(comp('shot', 'two')), [OTHER]: comp('other', 'two') });
  assert.deepEqual(x.w.trouble().broken, [{ file: SHOT, back: true }]);
  assert.deepEqual(await x.run('restore_whole', { files: [SHOT] }), { files: [SHOT] });
  assert.deepEqual([x.read(SHOT), x.read(OTHER)], [comp('shot', 'one'), comp('other', 'two')]);
  await x.look();
  assert.deepEqual(x.w.trouble().broken, []);
  const last = x.commits().at(-1)!;
  assert.deepEqual([last.op, last.changes.map((c) => c.path)], ['restore_whole', [SHOT]]);
  await x.run('undo');
  assert.equal(x.read(SHOT), cut(comp('shot', 'two')), 'what was written is still in the history');
});

test('JSON that does not parse goes back, an asset and moga.json, in one commit', async (t) => {
  const x = await open(t);
  await x.outside({ [CARD]: cut(ASSET), 'moga.json': cut(CONFIG) });
  const n = x.commits().length;
  assert.deepEqual((await x.run('restore_whole', { files: [CARD, 'moga.json'] })).files.sort(), [CARD, 'moga.json']);
  assert.deepEqual([x.read(CARD), x.read('moga.json')], [ASSET, CONFIG]);
  assert.equal(x.commits().length, n + 1);
});

test('broken twice in a row, a file goes back to before the first', async (t) => {
  const x = await open(t);
  await x.outside({ [SHOT]: comp('shot', 'two') });
  await x.outside({ [SHOT]: cut(comp('shot', 'three')) });
  await x.outside({ [SHOT]: cut(comp('shot', 'three')) + '<' });
  await x.run('restore_whole', { files: [SHOT] });
  assert.equal(x.read(SHOT), comp('shot', 'two'));
});

test('a new file that never parsed has nothing to go back to and stays, as does one that parses again', async (t) => {
  const x = await open(t);
  const NEW = 'compositions/new.tsx';
  await x.outside({ [NEW]: cut(comp('new', 'one')), [SHOT]: cut(comp('shot', 'two')) });
  assert.deepEqual(
    new Map(x.w.trouble().broken.map((b) => [b.file, b.back])),
    new Map([
      [NEW, false],
      [SHOT, true],
    ]),
  );
  // whole again on the disk before the watch has looked
  fs.writeFileSync(path.join(x.w.dir, SHOT), comp('shot', 'three'));
  assert.deepEqual(await x.run('restore_whole', { files: [NEW, SHOT] }), { files: [] });
  assert.deepEqual([x.read(NEW), x.read(SHOT)], [cut(comp('new', 'one')), comp('shot', 'three')]);
});

const trouble = (files: string[], gitLock = false, back = true): OutsideTrouble => ({ broken: files.map((file) => ({ file, back })), gitLock });
const files = (s: ReturnType<typeof heard>) => s.files.map((b) => b.file);

test('the notice goes on about the files that still do not parse, and says each once', () => {
  let s = heard(nothingSaid, trouble(['a', 'b']));
  s = heard(s, trouble(['b']));
  assert.deepEqual([showing(s), files(s)], ['files', ['b']], 'the first is whole again, the other is not');
  s = heard(s, trouble(['b', 'c']));
  assert.deepEqual(files(s), ['b', 'c']);
  s = heard(closed(s), trouble(['b', 'c']));
  assert.equal(showing(s), null, 'closed: not said again');
  s = heard(heard(s, trouble(['c'])), trouble(['b', 'c']));
  assert.deepEqual(files(s), ['b'], 'whole and then broken again is news');
  assert.equal(showing(heard(nothingSaid, trouble(['a']), 'a')), null, 'the tab in front says it');
});

test('a git lock left behind is said once the files are, and not lost', () => {
  const both = heard(nothingSaid, trouble(['a'], true));
  assert.equal(showing(both), 'files');
  assert.equal(showing(closed(both)), 'lock');
  assert.equal(showing(goneBack(both)), 'lock');
  assert.equal(showing(heard(both, trouble([], true))), 'lock');
  const lock = heard(nothingSaid, trouble([], true));
  assert.equal(showing(heard(heard(lock, trouble(['a'], true)), trouble([], true))), 'lock', 'a file broken meanwhile takes its place, then it is back');
  assert.equal(showing(heard(closed(lock), trouble([], true))), null);
  assert.equal(showing(heard(lock, trouble([]))), null);
  // one of two files has nothing to go back to: the notice stays for it
  const one = goneBack(
    heard(nothingSaid, {
      broken: [
        { file: 'a', back: true },
        { file: 'new', back: false },
      ],
      gitLock: false,
    }),
  );
  assert.deepEqual(files(one), ['new']);
});
