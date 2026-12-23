// The render grabber opens the stage page only once the display has drawn the blank page before it (ops/frame-grab.ts,
// #1536). The display here is what Chromium was measured to do: a page that takes the blank one's place before the
// display drew never draws.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDrawn } from '../ops/frame-grab.ts';
import { random } from './monkey/project.ts';

/** A display that draws the blank page at its `ready`-th begin-frame, and a page opened after that. */
function display(ready: number) {
  let asked = 0;
  let drawn = false;
  let page: { url: string; draws: boolean } | null = null;
  const call = async (method: string, params: { url?: string } = {}) => {
    if (method === 'Page.navigate') return void (page = { url: params.url!, draws: drawn });
    const hasDamage = page ? page.draws : ++asked >= ready;
    drawn ||= hasDamage;
    return { hasDamage };
  };
  return { call, page: () => page as { url: string; draws: boolean } | null };
}

test('a stage page opened by the grabber draws, however late the display draws the blank page', async () => {
  const r = random(1536);
  for (let i = 0; i < 40; i++) {
    const d = display(1 + Math.floor(r() * 12));
    await openDrawn(d.call, 'http://stage/');
    assert.equal(d.page()?.url, 'http://stage/');
    assert.ok((await d.call('HeadlessExperimental.beginFrame'))?.hasDamage);
  }
});

test('a display that never draws fails the opening, and no stage page is put on it', async () => {
  const d = display(Infinity);
  await assert.rejects(openDrawn(d.call, 'http://stage/', 30), /did not draw its blank page/);
  assert.equal(d.page(), null);
});
