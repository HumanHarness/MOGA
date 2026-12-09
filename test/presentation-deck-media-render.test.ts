import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

for (const withComponent of [false, true])
  test('HTML deck plays timed local media and stops at page boundaries' + (withComponent ? ' inside the component sandbox' : ''), async () => {
    const dir = tmpProject();
    const media = path.join(dir, 'media');
    await fs.mkdir(media, { recursive: true });
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=160x90:r=20:d=2',
      '-an',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(media, 'clip.mp4'),
    ]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', path.join(media, 'tone.wav')]);
    const tag = 'test-deck-media-counter';
    if (withComponent) {
      const folder = path.join(dir, 'components', tag);
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(
        path.join(folder, 'component.js'),
        'export default class extends HTMLElement { renderAt(t, props, ctx) { this.textContent = String(ctx.frame); } }',
      );
      await fs.writeFile(path.join(folder, 'schema.json'), '{"title":"Frame counter","properties":{}}');
    }
    const fixture = {
      version: 2,
      meta: { width: 320, height: 180, fps: 20, duration: 3, background: '#20362e' },
      elements: [
        ...(withComponent ? [{ id: 'counter', type: 'component', props: { tag, x: 40, y: 35, w: 70, h: 25 } }] : []),
        { id: 'clip', type: 'video', start: 0, end: 1.5, props: { src: '/media/clip.mp4', in: 0.25, x: 160, y: 90, w: 160, h: 90 } },
        { id: 'voice', type: 'audio', start: 0, end: 3, props: { src: '/media/tone.wav', in: 0.2, volume: 0.6 } },
        { id: 'caption', type: 'text', start: 1.5, end: 3, props: { text: '独立的第二页', x: 160, y: 90, w: 280, fontSize: 20 } },
      ],
    };
    await fs.writeFile(path.join(dir, 'compositions', 'deck.json'), JSON.stringify(fixture));
    const result = (await registry.run('export_html', { composition: 'deck', breaks: [1.5], allow_components: withComponent }, createContext(dir))) as {
      out: string;
    };
    const standalone = path.join(dir, 'standalone.html');
    await fs.rename(path.join(dir, result.out), standalone);
    await fs.rm(media, { recursive: true });

    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
      const errors: string[] = [];
      const remote: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) remote.push(r.url());
      });
      await page.addInitScript(() => {
        const p = AudioBufferSourceNode.prototype;
        const start = p.start;
        const state = { opened: [] as { skip: number; duration: number; hasSignal: boolean }[], ended: 0 };
        Object.defineProperty(window, 'audioProbe', { value: state });
        p.start = function (when?: number, skip?: number, duration?: number) {
          state.opened.push({
            skip: skip!,
            duration: duration!,
            hasSignal: !!this.buffer
              ?.getChannelData(0)
              .subarray(0, 512)
              .some((x) => Math.abs(x) > 0.01),
          });
          this.addEventListener('ended', () => state.ended++);
          return start.call(this, when!, skip!, duration!);
        };
      });
      await page.goto(pathToFileURL(standalone).href);
      const scope = withComponent ? await (await page.locator('#deck-sandbox').elementHandle())!.contentFrame() : page;
      assert.ok(scope);

      await scope.waitForFunction(() => document.getElementById('deck-window')?.dataset.page === '1');
      const voice = () =>
        scope.evaluate(
          () => (window as unknown as { audioProbe: { opened: { skip: number; duration: number; hasSignal: boolean }[]; ended: number } }).audioProbe,
        );
      assert.deepEqual((await voice()).opened, []);
      if (withComponent) {
        await scope.locator('#stage[data-frame="29"]').waitFor();
        assert.equal(await scope.locator(tag).textContent(), '29');
      }
      const clip = scope.locator('#stage video');
      await clip.waitFor();
      await scope.waitForFunction(() => !!document.querySelector('video')?.videoWidth);
      assert.equal(await clip.evaluate((v: HTMLVideoElement) => v.videoWidth), 160);
      assert.match((await clip.getAttribute('src')) ?? '', /^blob:/);

      await scope.locator('#deck-window').click();
      await scope.waitForFunction(() => {
        const frame = Number(document.getElementById('stage')?.dataset.frame);
        const v = document.querySelector('video');
        return frame >= 4 && frame < 23 && !!v && Math.abs(v.currentTime - (0.25 + frame / 20)) < 0.1;
      });
      assert.deepEqual((await voice()).opened[0], { skip: 0.2, duration: 1.5, hasSignal: true });
      await scope.waitForFunction(() => document.getElementById('deck-window')?.dataset.playing === 'false');
      await scope.waitForFunction(() => (window as unknown as { audioProbe: { ended: number } }).audioProbe.ended === 1);
      // The page clock can stop before the final asynchronous video seek has painted.
      await scope.locator('#stage[data-frame="29"]').waitFor();

      await scope.locator('#deck-window').press('r');
      await scope.waitForFunction(() => (window as unknown as { audioProbe: { opened: unknown[] } }).audioProbe.opened.length === 2);
      await scope.locator('#deck-window').press('ArrowRight');
      await scope.waitForFunction(() => (window as unknown as { audioProbe: { ended: number } }).audioProbe.ended === 2);
      assert.equal(await scope.locator('#deck-window').getAttribute('data-playing'), 'false');
      await scope.locator('#deck-window').press('r');
      await scope.waitForFunction(() => (window as unknown as { audioProbe: { opened: unknown[] } }).audioProbe.opened.length === 3);
      assert.equal((await voice()).opened[2]!.skip, 1.7);
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
    } finally {
      await browser.close();
    }
  });
