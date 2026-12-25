// Return in the feedback card's words and the chat's composer in a real browser, as an iPad (touch, a coarse pointer, no
// hover) and as a desktop (ui/send-keys.ts, ui/keyboard.ts). Against the packaged web Studio and a seeded project, so not
// in the fast tests:
//   pnpm studio:web && node scripts/studio-seed.ts --lang en   then   node scripts/studio-bench.ts --project <dir> --port 8790
//   MOGA_STUDIO_URL=http://127.0.0.1:8790/ node --test test/return-key-ipad.test.ts
// MOGA_SHOTS=<dir> also saves a picture of each, light and dark.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium, devices, type Page } from 'playwright';

const url = process.env.MOGA_STUDIO_URL;
const shots = process.env.MOGA_SHOTS;
const browser = url ? await chromium.launch() : null;
after(() => browser?.close());

const DEVICES = { ipad: devices['iPad Pro 11 landscape'], desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } };

async function studio(device: keyof typeof DEVICES, scheme: 'light' | 'dark') {
  const ctx = await browser!.newContext({ ...DEVICES[device], colorScheme: scheme });
  await ctx.addInitScript(() => {
    const at = 'nsh:app.moga.studio:';
    localStorage.setItem(at + 'moga.ask-analytics', 'off');
    localStorage.setItem(at + 'moga.launcher', 'off');
    localStorage.setItem(at + 'moga.settings', JSON.stringify({ ui: 'en' }));
  });
  const page = await ctx.newPage();
  const sent: string[] = [];
  page.on('request', (r) => {
    const op = /api\/ops\/(\w+)$/.exec(r.url())?.[1];
    if (op === 'add_note' || op === 'mark_example' || op === 'chat_send') sent.push(op);
  });
  await page.goto(url!);
  await page.waitForSelector('[data-testid="comment-frame"]', { timeout: 30000 });
  await page.waitForTimeout(2000);
  const press = (sel: string) => (device === 'ipad' ? page.tap(sel) : page.click(sel));
  return { page, sent, press, close: () => ctx.close() };
}

const lines = (page: Page) => page.locator('[data-testid="toolbar-draft"] textarea').inputValue();
// the web's rich editor draws its own text over a hidden field: a line is a row of runs at its own height
const paragraphs = (page: Page) =>
  page.evaluate(() => {
    const runs = [...document.querySelectorAll('[data-testid="composer"] .nsh-run')].filter((r) => /\w/.test(r.textContent ?? ''));
    return new Set(runs.map((r) => Math.round(r.getBoundingClientRect().top))).size;
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`iPad, ${scheme}: Return adds a line in the feedback card and the composer; Send sends`, { skip: !url, timeout: 90_000 }, async () => {
    const { page, sent, press, close } = await studio('ipad', scheme);
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    await press('[data-testid="comment-frame"]');
    await press('[data-testid="toolbar-draft"] textarea');
    await page.keyboard.type('The title enters too late');
    await page.keyboard.press('Enter');
    await page.keyboard.type('and the logo is too small');
    await page.waitForTimeout(500);
    assert.equal(await lines(page), 'The title enters too late\nand the logo is too small');
    assert.deepEqual(sent, []);
    if (shots) await page.screenshot({ path: path.join(shots, `after-ipad-${scheme}.png`) });
    await press('[data-testid="toolbar-send"] >> nth=0');
    await page.waitForTimeout(1000);
    assert.ok(sent.length > 0, 'the button sends');
    const before = sent.length;

    await press('[data-testid="composer"]');
    await page.keyboard.type('First line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('second line');
    await page.waitForTimeout(500);
    assert.equal(await paragraphs(page), 2);
    if (shots) await page.screenshot({ path: path.join(shots, `after-ipad-composer-${scheme}.png`) });
    assert.equal(sent.length, before, 'Return in the composer sends nothing');
    await close();
  });

  test(`desktop, ${scheme}: Enter sends the feedback, as before`, { skip: !url, timeout: 90_000 }, async () => {
    const { page, sent, press, close } = await studio('desktop', scheme);
    await press('[data-testid="comment-frame"]');
    await press('[data-testid="toolbar-draft"] textarea');
    await page.keyboard.type('The title enters too late');
    if (shots) await page.screenshot({ path: path.join(shots, `after-desktop-${scheme}.png`) });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);
    assert.ok(sent.length > 0, 'Enter sends');
    await close();
  });
}
