// A page that died without unloading (web/src/alive.ts): the next page of the tab finds its mark and says so, a page
// that unloaded leaves none, and the mark says whether it was on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, keepAlive, lastPage } from '../web/src/alive.ts';

function tab() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}
/** A page of the tab: its clock, its beats and its unload, run by hand. */
function page(store: ReturnType<typeof tab>, t: { now: number }, visible = { on: true }) {
  let beat = () => {};
  let hide = () => {};
  let shown = () => {};
  const last = keepAlive({
    store,
    now: () => t.now,
    visible: () => visible.on,
    what: () => 'moga-promo',
    every: (f) => void (beat = f),
    onHide: (f) => void (hide = f),
    onVisibility: (f) => void (shown = f),
  });
  return { last, beat: () => beat(), unload: () => hide(), visibility: () => shown() };
}

test('a page that unloads leaves no mark: the next one finds nothing', () => {
  const store = tab();
  const t = { now: 1000 };
  const a = page(store, t);
  assert.equal(a.last, null);
  a.unload();
  assert.equal(store.data.has(KEY), false);
  assert.equal(page(store, t).last, null);
});

test('a page that died on screen leaves its mark: the next one finds it, with when and what', () => {
  const store = tab();
  const t = { now: 1000 };
  const a = page(store, t);
  t.now = 21000;
  a.beat();
  // killed (jetsam): no unload; the tab loads again 4 s later
  t.now = 25000;
  const b = page(store, t);
  assert.deepEqual(b.last, { at: 21000, visible: true, started: 1000, what: 'moga-promo' });
  assert.deepEqual(lastPage(store)?.started, 25000, 'the new page keeps its own mark');
});

test('a page killed in the background says so', () => {
  const store = tab();
  const t = { now: 0 };
  const shown = { on: true };
  const a = page(store, t, shown);
  shown.on = false;
  a.visibility();
  assert.equal(page(store, t).last?.visible, false);
});
