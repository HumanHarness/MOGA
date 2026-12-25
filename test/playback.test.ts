// What the engine's page decodes as a clip plays (runtime/engine-media.ts), in a browser: the frames asked for, each once,
// in time. Needs Chromium and ffmpeg, so it runs in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const dir = ctx.project.dir;
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
const server = await listen(createStageHandler(ctx.project), 0);
// sound plays without a click first, as in the Studio (the press of Play is the app's, not the page's)
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
after(async () => {
  await browser.close();
  server.close();
});

test('the engine page decodes previews by element, reopens after a cut and reads full-sized pixels for export', async () => {
  const { makeProxy } = await import('../ops/proxy.ts');
  const src = 'media/portrait.mp4';
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=900x1500:rate=24:duration=0.5', '-c:v', 'libx264', path.join(dir, src)]);
  assert.ok(await makeProxy(dir, src));
  const page = await browser.newPage();
  try {
    await page.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/runtime/engine-stage.html');
    // Studio also runs the engine inside a srcdoc frame, with its media served from the project's base URL.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          const frame = document.createElement('iframe');
          frame.onload = () => done();
          frame.srcdoc = '<base href="' + document.baseURI + '">';
          document.body.append(frame);
        }),
    );
    const studio = page.frames().find((frame) => frame.url() === 'about:srcdoc');
    assert.ok(studio);
    const decode = async (src: string) => {
      const { mediaDriver } = (await import('/runtime/engine-media.ts' as string)) as typeof import('../runtime/engine-media.ts');
      const received: { op: string; preview?: string; height?: number; times?: number[]; index?: number }[] = [];
      const errors: string[] = [];
      const delivered: number[] = [];
      let seeking = false;
      const request = (frames: number[]) => driver.want([{ src, preview: 'a', waited: true, frames }]);
      const driver = mediaDriver(
        async (req) => {
          if (seeking && req.op === 'frame' && req.preview === 'a') {
            delivered.push(Number(req.index));
            // a draw made before this frame landed still asks for it; a seek then takes the place of the rest
            if (delivered.length === 1) request([6, 7, 8, 9]);
            if (req.index === 7) request([10, 11]);
          }
          // the frame asked for; a decoder that holds its last frames back decodes on past it, and those are handed in too
          else if (req.op !== 'frame' || req.index === 4) received.push(req);
          return { answer: {} };
        },
        (file) => new URL('/' + file, document.baseURI).href,
        () => {},
        { planes: false, unplayable: (_, error) => errors.push(error) },
      );
      async function send(open: boolean, preview?: string) {
        const n = received.length;
        driver.want([{ src, preview, open, waited: true, frames: open ? [] : [4] }]);
        const end = performance.now() + 10000;
        while (!errors.length && received.length === n && performance.now() < end) await new Promise((r) => setTimeout(r, 10));
        if (!received[n]) throw new Error(errors.join(', ') || 'the engine received no ' + (open ? 'timing' : 'frame'));
      }
      await send(true, 'a');
      await send(false, 'a');
      await send(true, 'b');
      await send(false, 'b');
      // Exactly two drawings without a, then a new open for a on the third.
      await send(true, 'a');
      await send(false, 'a');
      seeking = true;
      request([6, 7, 8]);
      const end = performance.now() + 10000;
      while (!errors.length && !delivered.includes(11) && performance.now() < end) await new Promise((r) => setTimeout(r, 10));
      seeking = false;
      await send(true);
      await send(false);
      const sizes = received.map((r) => [r.preview ?? 'original', r.times?.length ?? r.height]);
      return { sizes, delivered, errors };
    };
    const expected = [
      ['a', 12],
      ['a', 1200],
      ['b', 12],
      ['b', 1200],
      ['a', 12],
      ['a', 1200],
      ['original', 12],
      ['original', 1500],
    ];
    for (const frame of [page.mainFrame(), studio]) {
      const result = await frame.evaluate(decode, src);
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.sizes, expected);
      // the frame being handed over is not decoded again, and the seek replaces 8 and 9
      assert.deepEqual(result.delivered, [6, 7, 10, 11]);
    }
  } finally {
    await page.close();
  }
});

test('the engine page keeps up with the clock on a clip with long GOPs, decoding each frame once (#1495)', async () => {
  // 1080p with a key frame every 250 frames (ffmpeg's default): a decoder started again at each frame drawn decodes from
  // the key frame each time and falls ever further behind
  const src = 'media/long-gop.mp4';
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=30:duration=6',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-g',
    '250',
    '-bf',
    '2',
    path.join(dir, src),
  ]);
  const page = await browser.newPage();
  try {
    await page.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/runtime/engine-stage.html');
    const got = await page.evaluate(async (src) => {
      const { mediaDriver } = (await import('/runtime/engine-media.ts' as string)) as typeof import('../runtime/engine-media.ts');
      const handed = new Set<number>();
      const errors: string[] = [];
      let opened = false;
      let handedTwice = 0;
      const driver = mediaDriver(
        async (req) => {
          if (req.op === 'clip') opened = true;
          if (req.op === 'frame') {
            if (handed.has(req.index as number)) handedTwice++;
            handed.add(req.index as number);
          }
          return { answer: {} };
        },
        (file) => new URL('/' + file, document.baseURI).href,
        () => {},
        { unplayable: (_, error) => errors.push(error) },
      );
      driver.want([{ src, open: true, frames: [], waited: true }]);
      while (!opened && !errors.length) await new Promise((r) => setTimeout(r, 10));
      // as the engine asks while playing (engine/src/media/mod.rs, Fed): at each frame drawn, that frame and the next 6
      // not handed in yet
      const lag: number[] = [];
      const t0 = performance.now();
      let drawn = -1;
      while (drawn < 150 && !errors.length) {
        const f = Math.floor(((performance.now() - t0) / 1000) * 30);
        if (f !== drawn) {
          drawn = f;
          const frames = [...Array(7).keys()].map((k) => f + k).filter((i) => !handed.has(i));
          driver.want([{ src, frames, waited: frames[0] === f }]);
          let newest = -1;
          for (const i of handed) if (i <= f && i > newest) newest = i;
          lag.push(f - newest);
        }
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { errors, lag, handed: handed.size, handedTwice };
    }, src);
    assert.deepEqual(got.errors, []);
    // after the first half second, the frame drawn has come (or the one before it) almost every time
    const late = got.lag.slice(15).filter((l) => l > 1);
    assert.ok(late.length <= 0.1 * got.lag.length, `late at ${late.length} of ${got.lag.length} frames drawn: ${got.lag.join(' ')}`);
    assert.ok(got.handed >= 150, `${got.handed} frames handed in`);
    assert.equal(got.handedTwice, 0);
  } finally {
    await page.close();
  }
});
