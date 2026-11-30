// Headless Studio test: no display, no GPU. Builds nothing itself; run `pnpm build` first.
// Screenshots land in out/studio/ (light and dark).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright';
import type { Server } from 'node:http';
import type { Context } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createHandler, listen } from '../server/http.ts';
import { REPO, tmpProject } from './helpers.ts';

const shots = path.join(REPO, 'out/studio');
let srv: Server, browser: Browser, page: Page, ctx: Context, base: string;
const errors: string[] = [];

before(async () => {
  fs.mkdirSync(shots, { recursive: true });
  ctx = createContext(tmpProject());
  srv = await listen(createHandler(ctx.project, { registry, ctx }));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  ctx.renderer.baseUrl = base;
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/');
  await page.getByTestId('lint-status').filter({ hasText: '检查通过' }).waitFor();
});
after(async () => {
  await browser?.close();
  await ctx?.renderer.close();
  srv?.close();
});

const stageTime = () =>
  page
    .frameLocator('[data-testid=stage]')
    .locator('body')
    .evaluate(() => window.TOTAL);

test('opens on the first composition with lint passing', async () => {
  await page.getByRole('heading', { name: 'Tobs teaser' }).waitFor();
  assert.ok(Math.abs((await stageTime()) - 10.667) < 0.01);
});

test('the scrubber drives the real stage', async () => {
  const slider = page.getByRole('slider', { name: '时间' });
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  const clock = await page.getByTestId('clock').textContent();
  assert.notEqual(clock, '0.00 s · f0');
  await page.evaluate(() => {});
  await page.screenshot({ path: path.join(shots, 'composition-light.png') });
});

test('a review note left in the UI lands in the composition on disk', async () => {
  await page.getByRole('textbox').fill('按钮按下太快，晚半拍');
  await page.getByRole('button', { name: '留言' }).click();
  await page.getByRole('button', { name: /按钮按下太快/ }).waitFor();
  const notes: any = await registry.run('list_notes', { composition: 'teaser', status: 'open' }, ctx);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].author, 'human');
});

test('an agent edit through the CLI shows up live, and lint reacts', async () => {
  execFileSync(process.execPath, [
    path.join(REPO, 'cli/moga.ts'),
    'set-keyframe',
    '--project',
    ctx.project.dir,
    '--composition',
    'teaser',
    '--scene',
    'intro',
    '--layer',
    'headline',
    '--prop',
    'y',
    '--from',
    '590',
    '--to',
    '500',
    '--at',
    '2.5',
    '--index',
    '0',
  ]);
  await page.getByTestId('lint-status').filter({ hasText: '错误' }).waitFor({ timeout: 15000 });
  execFileSync(process.execPath, [
    path.join(REPO, 'cli/moga.ts'),
    'set-keyframe',
    '--project',
    ctx.project.dir,
    '--composition',
    'teaser',
    '--scene',
    'intro',
    '--layer',
    'headline',
    '--prop',
    'y',
    '--from',
    '590',
    '--to',
    '500',
    '--at',
    '0.3',
    '--index',
    '0',
  ]);
  await page.getByTestId('lint-status').filter({ hasText: '检查通过' }).waitFor({ timeout: 15000 });
});

test('assets preview on their own and loop their entrance', async () => {
  await page
    .getByRole('link', { name: 'botCard' })
    .or(page.getByRole('button', { name: 'botCard' }))
    .first()
    .click();
  await page.getByRole('heading', { name: 'botCard' }).waitFor();
  await page.getByText('用在 teaser').waitFor();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(shots, 'asset-light.png') });
});

test('dark mode themes the chrome and the stage', async () => {
  await page.getByRole('button', { name: '切换到深色' }).click();
  await page
    .getByRole('link', { name: 'Tobs teaser' })
    .or(page.getByRole('button', { name: 'Tobs teaser' }))
    .first()
    .click();
  await page.getByRole('heading', { name: 'Tobs teaser' }).waitFor();
  const slider = page.getByRole('slider', { name: '时间' });
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  await page.waitForTimeout(300);
  const bg = await page
    .frameLocator('[data-testid=stage]')
    .locator('body')
    .evaluate(() => getComputedStyle([...document.querySelectorAll<HTMLElement>('.scene')].find((e) => e.style.display !== 'none')!).backgroundColor);
  assert.equal(bg, 'rgb(13, 14, 18)'); // md.sys.color.surface, classic-blue dark
  await page.screenshot({ path: path.join(shots, 'composition-dark.png') });
  await page
    .getByRole('link', { name: 'ctaButton' })
    .or(page.getByRole('button', { name: 'ctaButton' }))
    .first()
    .click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(shots, 'asset-dark.png') });
  assert.deepEqual(errors, []);
});

test('the language switch shows the video in another language', async () => {
  await page
    .getByRole('link', { name: 'Tobs teaser' })
    .or(page.getByRole('button', { name: 'Tobs teaser' }))
    .first()
    .click();
  const stageText = () =>
    page
      .frameLocator('[data-testid=stage]')
      .locator('body')
      .evaluate(() => {
        window.renderFrame(7.6);
        return document.getElementById('stage')!.innerText;
      });
  await page.getByRole('radio', { name: 'English' }).click();
  await page.getByTestId('lint-status').filter({ hasText: '检查通过' }).waitFor();
  await page.waitForFunction(() => document.querySelector<HTMLIFrameElement>('[data-testid=stage]')?.src.includes('lang=en'));
  const until = async (re: RegExp) => {
    for (let i = 0; i < 50 && !re.test(await stageText().catch(() => '')); i++) await page.waitForTimeout(100);
    assert.match(await stageText(), re);
  };
  await until(/One sentence, one squad[\s\S]*Build a tech squad/);
  await page.screenshot({ path: path.join(shots, 'language-en-dark.png') });
  await page.getByRole('button', { name: '切换到浅色' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, 'language-en-light.png') });
  await page.getByRole('radio', { name: '中文' }).click();
  await page.waitForFunction(() => !document.querySelector<HTMLIFrameElement>('[data-testid=stage]')?.src.includes('lang='));
  await until(/一句话，组一支小队/);
  assert.deepEqual(errors, []);
});
