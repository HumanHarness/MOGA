// Two real region selections. Delay the first stage reply until the second selection is waiting.
// Run after pnpm studio:web. An optional directory saves screenshots of both themes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { launch, openStudio, REPO } from './studio.ts';

const evidence = process.env.REGION_SHOTS;
const baseline = process.env.REGION_EXPECT_OLD === '1';
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-region-'));
const compDir = path.join(project, 'compositions');
fs.mkdirSync(compDir);
fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Region selections' }));
function fixture(name, left, right) {
  fs.writeFileSync(
    path.join(compDir, name + '.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 480, height: 270, fps: 12, background: '#112233' },
      elements: [
        [left, 100, '#dd1133'],
        [right, 380, '#33dd11'],
      ].map(([id, x, fill]) => ({ id, type: 'shape', start: 0, end: 3, props: { x, y: 135, w: 55, h: 55, fill } })),
    }),
  );
}
fixture('main', 'left-original', 'right-new');
fixture('other', 'other-left', 'other-right');
if (evidence) fs.mkdirSync(evidence, { recursive: true });
const child = spawn(process.execPath, [path.join(REPO, 'cli/moga.ts'), 'serve', '--project', project, '--port', '0'], {
  cwd: REPO,
  env: { ...process.env, MOGA_HOME: path.join(project, 'home') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const base = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Studio startup timed out')), 60000);
  child.once('error', reject);
  child.once('exit', (code) => {
    clearTimeout(timer);
    reject(new Error('Studio exited ' + code));
  });
  child.stdout.on('data', (chunk) => {
    const found = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\/k\/[0-9a-f]+/);
    if (found) {
      clearTimeout(timer);
      resolve(found[0]);
    }
  });
});
const browser = await launch('chromium');
try {
  for (const theme of evidence ? ['light', 'dark'] : ['light']) {
    const studio = await openStudio(browser, await base, {
      engine: 'chromium',
      served: true,
      project,
      composition: 'main',
      colorScheme: theme,
      storage: {
        'moga.settings': JSON.stringify({ ui: 'en', appearance: theme }),
        'moga.composition': 'main',
        'moga.layout.v2': JSON.stringify({ layout: { t: 'stack', id: 'only', tabs: ['preview'] } }),
      },
    });
    const { page } = studio;
    const iframe = await page.getByTestId('stage-frame').locator('iframe').elementHandle();
    const stage = await iframe.contentFrame();
    async function select(x) {
      const box = await page.getByTestId('inspector').boundingBox();
      assert(box);
      const cx = box.x + (box.width * x) / 480;
      const cy = box.y + box.height / 2;
      const d = (box.width * 44) / 480;
      await page.mouse.move(cx - d, cy - d);
      await page.mouse.down();
      await page.mouse.move(cx + d, cy + d, { steps: 6 });
      await page.mouse.up();
    }
    await stage.waitForSelector('[data-layer=right-new]');
    await stage.evaluate(() => {
      const held = [];
      const post = window.nsh.postMessage.bind(window.nsh);
      window.nsh.postMessage = (data) => {
        const message = JSON.parse(data);
        if (message.type === 'hit' && held.length < 2) held.push(message);
        else post(data);
      };
      window.held = held;
      window.deliver = (i) => post(JSON.stringify(held[i]));
    });
    await select(100);
    await stage.waitForFunction(() => window.held.length === 1);
    await select(380);
    await stage.waitForFunction(() => window.held.length === 2);
    assert.deepEqual(await stage.evaluate(() => window.held.map((m) => m.layers)), [['left-original'], ['right-new']]);
    await stage.evaluate(() => window.deliver(0));
    await stage.evaluate(() => window.deliver(1));
    const expected = baseline ? 'left-original' : 'right-new';
    await page.getByTestId('toolbar-selected-' + expected).waitFor({ timeout: 2500 });
    if (evidence) await page.screenshot({ path: path.join(evidence, (baseline ? 'before-' : 'after-') + theme + '.png') });
    console.log(theme, 'dragged left then right, selected', expected);
    if (!baseline && theme === 'light') {
      await page.keyboard.press('Escape');
      await stage.evaluate(() => {
        const post = window.nsh.postMessage.bind(window.nsh);
        const clicks = [];
        window.nsh.postMessage = (data) => {
          const m = JSON.parse(data);
          if (m.type === 'pick' && !m.hover) clicks.push(data);
          else post(data);
        };
        window.clickReplies = clicks;
        window.releaseClick = (i) => post(clicks[i]);
      });
      const frame = await page.getByTestId('inspector').boundingBox();
      assert(frame);
      const clickAt = (x) => page.mouse.click(frame.x + (frame.width * x) / 480, frame.y + frame.height / 2);
      await clickAt(100);
      await stage.waitForFunction(() => window.clickReplies.length === 1);
      await clickAt(380);
      await stage.waitForFunction(() => window.clickReplies.length === 2);
      await stage.evaluate(() => {
        window.releaseClick(0);
        window.releaseClick(1);
      });
      await page.getByTestId('toolbar-selected-right-new').waitFor();
      assert.equal(await page.getByTestId('toolbar-selected-left-original').count(), 0);
      console.log('An expired point selection left the newer click selected');
      await page.keyboard.press('Escape');
      await stage.evaluate(() => {
        window.held.length = 0;
      });
      await select(100);
      await stage.waitForFunction(() => window.held.length === 1);
      await page.keyboard.press('Control+k');
      await page.getByTestId('palette-input').click();
      await page.keyboard.type('other');
      await page.getByTestId('palette-row-composition:other').click();
      const otherIframe = await page.getByTestId('stage-frame').locator('iframe').elementHandle();
      const other = await otherIframe.contentFrame();
      await other.waitForSelector('[data-layer=other-right]');
      if (!stage.isDetached())
        await stage.evaluate(() => {
          window.deliver?.(0);
          if (window.held) window.held.length = 2;
        });
      await select(380);
      await page.getByTestId('toolbar-selected-other-right').waitFor({ timeout: 4000 });
      assert.equal(await page.getByTestId('toolbar-selected-left-original').count(), 0);
      console.log('Switched compositions with a pending region query, selected other-right');
    }
    await studio.close();
  }
} finally {
  await browser.close();
  if (child.exitCode === null && child.signalCode === null) {
    const stopped = once(child, 'exit');
    child.kill();
    await stopped;
  }
  fs.rmSync(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
