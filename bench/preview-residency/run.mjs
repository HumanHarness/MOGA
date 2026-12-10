import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webkit } from 'playwright';
import { createContext } from '../../ops/context.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';

const project = path.resolve(process.argv[2]);
const small = process.argv.includes('--small');
const scale = process.argv.includes('--full') ? 1 : 0.25;
const output = path.resolve(scale === 1 ? 'out/preview-full.json' : small ? 'out/preview-small.json' : 'out/preview-residency.json');
const ctx = createContext(project);
const server = await listen(createStageHandler(ctx.project), 0);
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await webkit.launch();
const results = [];
const frames = Array.from({ length: 60 }, (_, i) => (i < 30 ? i : i + 90));
try {
  const payload = await (await fetch(base + '/api/stage?composition=promo')).json();
  for (let round = 0; round < 5; round++) {
    for (const mode of small ? ['ram-small'] : round % 2 ? ['ram', 'segment'] : ['segment', 'ram']) {
      const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
      try {
        await page.goto(base + '/runtime/stage.html?frameCache=' + mode);
        await page.evaluate(
          async ({ doc, tokens, scale }) => {
            window.MOGA.viewGroup('world');
            window.MOGA.setBakeScale(scale);
            await import('/runtime/depth.ts').then((m) => m.setMotionLevel('off'));
            await window.MOGA.load(doc, tokens, { live: true, previewScale: scale, at: 0 });
            document.querySelector('#stage').style.transform = 'scale(0.25)';
          },
          { ...payload, scale },
        );
        const sample = await page.evaluate(async (frames) => {
          const api = window.MOGA;
          const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
          const canvas = () => document.querySelector('canvas.baked');
          const visible = () => canvas() && canvas().style.display !== 'none';
          async function settle(n) {
            const start = performance.now();
            await api.scrub(n / 30);
            while (!visible()) {
              if (performance.now() - start > 3000) throw Error('No baked frame at ' + n);
              await raf();
            }
          }
          const traces = {};
          async function measure(name, seq) {
            const intervals = [];
            let immediate = 0;
            let start = performance.now();
            for (const n of seq) {
              await raf();
              const now = performance.now();
              intervals.push(now - start);
              start = now;
              void api.scrub(n / 30);
              if (visible()) immediate++;
            }
            await raf();
            intervals.shift();
            intervals.push(performance.now() - start);
            intervals.sort((a, b) => a - b);
            traces[name] = { immediate, p95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1] };
          }
          await settle(135);
          await measure('firstPass', frames);
          const start = performance.now();
          for (const n of frames) await settle(n);
          const fillMs = performance.now() - start;
          await measure('forward', frames);
          await measure('reverse', [...frames].reverse());
          const jumps = frames.map((_, i) => (i % 2 ? 0 : 120) + ((i * 11 + 2) % 30));
          await measure('jump', jumps);
          const local = Array.from({ length: 8 }, (_, i) => 120 + i);
          for (const n of local) await settle(n);
          await measure(
            'revisitEight',
            Array.from({ length: 56 }, (_, i) => local[(i * 5) % 8]),
          );
          const hashes = [];
          for (const n of jumps.slice(0, 12)) {
            await settle(n);
            const c = canvas();
            const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)), (b) => b.toString(16).padStart(2, '0')).join(''));
          }
          return { traces, fillMs, hashes, width: canvas().width, height: canvas().height };
        }, frames);
        assert.equal(sample.width, 1920 * scale);
        assert.equal(sample.height, 1080 * scale);
        if (round === 0 && mode.startsWith('ram')) {
          const index = '**/baked/index.json';
          const painted = () => page.locator('canvas.baked:visible').count();
          await page.route(index, (route) => route.fulfill({ json: { version: 3, segments: [] } }));
          await page.evaluate(() => window.MOGA.refreshBake());
          await page.evaluate(() => window.MOGA.scrub(9 / 30));
          assert.equal(await painted(), 0, 'withdrawn frames must leave RAM');
          await page.unroute(index);
          await page.evaluate(() => window.MOGA.refreshBake());
          await page.locator('canvas.baked:visible').waitFor();
          await page.evaluate(() => window.MOGA.setBakeScale(0.0625));
          await page.evaluate(() => window.MOGA.scrub(9 / 30));
          assert.equal(await painted(), 0, 'changing preview resolution must invalidate RAM');
        }
        results.push({ round, mode, ...sample });
        fs.writeFileSync(output, JSON.stringify(results, null, 2));
        console.log(round, mode, JSON.stringify(sample.traces));
      } finally {
        await page.close();
      }
    }
  }
  for (const result of results) assert.deepEqual(result.hashes, results[0].hashes);
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
}
