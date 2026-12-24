// Two tabs change one value and the older edit reaches browser storage last (#2046, web/src/edit-times.ts): the newer
// one stays. Two copies of a file and the storage between them, with the clock in the test's hands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edited, heard, mine, theirs } from '../web/src/edit-times.ts';
import '../ops/tsx-parse.ts';

// one tab: no other to talk to, and an open channel keeps the process
delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;
const { merge, remember } = await import('../web/src/tabs.ts');

const bytes = (s: string) => new TextEncoder().encode(s);
let n = 0;
/** A file two tabs have: `mine` is this tab's, edited here; the other tab's edits are only heard of. */
function shared(name: string, was: string) {
  const abs = `/moga/${++n}/${name}`;
  remember(abs, bytes(was));
  let text = was;
  return {
    edit: (to: string, at: number) => edited(abs, name, (text = to), was, at),
    /** The other tab stored this text, changed at these times; what this tab stores on top of it. */
    onto(other: string, times: Parameters<typeof heard>[1]) {
      heard(abs, times);
      return merge(name, was, text, other, { mine: mine(abs)!, theirs: theirs(abs)! });
    },
  };
}

test('the newer edit of a value stays, whichever tab stores last', () => {
  const f = shared('moga.json', '{"name":"a","fps":30}');
  f.edit('{"name":"mine","fps":30}', 1_000);
  assert.deepEqual(JSON.parse(f.onto('{"name":"theirs","fps":60}', { at: 5_000 })), { name: 'theirs', fps: 60 });
  const g = shared('moga.json', '{"name":"a","fps":30}');
  g.edit('{"name":"mine","fps":30}', 9_000);
  assert.deepEqual(JSON.parse(g.onto('{"name":"theirs","fps":60}', { at: 5_000 })), { name: 'mine', fps: 60 });
});

test('a new edit of one value takes no old edit of another along', () => {
  const f = shared('moga.json', '{"name":"a","fps":30}');
  f.edit('{"name":"mine","fps":30}', 1_000);
  f.edit('{"name":"mine","fps":60}', 9_000);
  assert.deepEqual(JSON.parse(f.onto('{"name":"theirs","fps":25}', { at: 5_000 })), { name: 'theirs', fps: 60 });
  const g = shared('moga.json', '{"name":"a","fps":30}');
  g.edit('{"name":"mine","fps":60}', 5_000);
  const times = { at: 9_000, parts: [[['name'], 1_000]] as [string[], number][] };
  assert.deepEqual(JSON.parse(g.onto('{"name":"theirs","fps":25}', times)), { name: 'mine', fps: 25 });
});

test('a composition in TSX is merged so by attribute, and text as one value', () => {
  const at = (x: number, y: number) =>
    `export default (\n  <Composition width={100} height={100} duration={2}>\n    <Text id="t" x={${x}} y={${y}}>a</Text>\n  </Composition>\n);\n`;
  const f = shared('compositions/a.tsx', at(0, 0));
  f.edit(at(1, 0), 1_000);
  const out = f.onto(at(5, 5), { at: 5_000 });
  assert.match(out, /x=\{5\}/);
  assert.match(out, /y=\{5\}/);
  const g = shared('notes.md', 'a');
  g.edit('mine', 1_000);
  assert.equal(g.onto('theirs', { at: 5_000 }), 'theirs');
});

test('replies both tabs added stay, however old', () => {
  const note = (...ids: string[]) => JSON.stringify({ thread: ids.map((id) => ({ id, text: id })) });
  const f = shared('library/examples/n.json', note('a'));
  f.edit(note('a', 'mine'), 1_000);
  const ids = (JSON.parse(f.onto(note('a', 'theirs'), { at: 5_000 })) as { thread: { id: string }[] }).thread.map((r) => r.id);
  assert.deepEqual(ids.sort(), ['a', 'mine', 'theirs']);
});
