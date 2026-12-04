// The web Studio's chat box (NSH's RichEditor) types through a hidden textarea 1px wide at the caret. Its text wrapped at
// every character, so while an input method composed, the textarea scrolled a line per key and the composition's first
// character, where the browser puts the candidate bar, jumped up and down. web/src/ime.ts holds it still. Needs
// Chromium, so it runs in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { chromium, type Page } from 'playwright';

const browser = await chromium.launch();
after(() => browser.close());

const ime = stripTypeScriptTypes(fs.readFileSync(new URL('../web/src/ime.ts', import.meta.url), 'utf8'));
// the RichEditor's proxy as NSH's web runtime lays it out: an inert box at the caret, the field placed in it inline
const FIELD = 'left: 0px; top: 0px; width: 1px; height: 17px;';
const page = (steady: boolean) =>
  `<style>.nsh-field{position:absolute;border:0;outline:none;background:transparent;padding:0;margin:0;resize:none;font:16px/17px sans-serif;white-space:pre-wrap}</style>` +
  `<div class="nsh-inert" style="position:absolute;left:200px;top:300px;width:1px;height:17px"><textarea class="nsh-field" style="${FIELD}"></textarea></div>` +
  (steady ? `<script type="module">${ime}\nsteadyComposition();</script>` : '');

/** Types `keys` as one composition after `before`, and where its first character is on screen after each key. */
async function compose(p: Page, before: string, keys: string): Promise<number[][]> {
  await p.evaluate((text) => {
    const ta = document.querySelector('textarea')!;
    ta.focus();
    ta.value = text;
    ta.setSelectionRange(text.length, text.length);
    const w = window as unknown as { at: () => number[]; start: number };
    w.start = text.length;
    // a copy of the field's box, font, wrapping and scroll, with a marker where the composition starts
    w.at = () => {
      const s = getComputedStyle(ta);
      const r = ta.getBoundingClientRect();
      const m = document.createElement('div');
      for (const k of ['font', 'whiteSpace', 'overflowWrap', 'lineHeight', 'width'] as const) m.style[k] = s[k];
      Object.assign(m.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        visibility: 'hidden',
      });
      m.textContent = ta.value.slice(0, w.start);
      const mark = document.createElement('span');
      mark.textContent = ta.value.slice(w.start) || '.';
      m.append(mark);
      document.body.append(m);
      const at = [Math.round(r.left + mark.offsetLeft - ta.scrollLeft), Math.round(r.top + mark.offsetTop - ta.scrollTop)];
      m.remove();
      return at;
    };
  }, before);
  const cdp = await p.context().newCDPSession(p);
  const seen: number[][] = [];
  let text = '';
  for (const k of keys) {
    text += k;
    await cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    // the textarea scrolls to its caret on the frame after the key
    await p.evaluate(() => new Promise(requestAnimationFrame));
    seen.push(await p.evaluate(() => (window as unknown as { at: () => number[] }).at()));
  }
  await cdp.send('Input.insertText', { text: '是哒哒哒' });
  return seen;
}

test('without it, the composition start climbs a line per key', async () => {
  const p = await browser.newPage();
  await p.setContent(page(false));
  const ys = new Set((await compose(p, 'hi ', "s'da'da'da")).map(([, y]) => y));
  assert.ok(ys.size > 3, `the start stayed on ${[...ys]}`);
  await p.close();
});

test('while an input method composes, its first character stays where the caret was', async () => {
  const p = await browser.newPage();
  await p.setContent(page(true));
  for (const before of ['', 'hello there ', 'first line\nsecond ']) {
    const seen = await compose(p, before, "s'da'da'da'da");
    assert.deepEqual(new Set(seen.map(String)), new Set([String(seen[0])]), `${JSON.stringify(before)}: ${JSON.stringify(seen)}`);
    // where the caret was: the field's corner, give or take the pixel a platform's font metrics round differently
    const [x, y] = seen[0]!;
    assert.ok(Math.abs(x! - 200) <= 1 && Math.abs(y! - 300) <= 1, `starts at ${seen[0]}`);
    // the composition over, the field has NSH's own place and wrapping again
    const after = await p.evaluate(() => {
      const ta = document.querySelector('textarea')!;
      return [ta.style.cssText, getComputedStyle(ta).whiteSpace, ta.value];
    });
    assert.deepEqual(after, [FIELD, 'pre-wrap', `${before}是哒哒哒`]);
  }
  await p.close();
});
