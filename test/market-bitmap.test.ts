import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from './slow-test.ts';
import { launchChromium } from './web-chromium.ts';

declare const pageDrawer: typeof import('../runtime/engine-pages.ts').pageDrawer;

test('the isolated Marketplace device delivers visible, changing pixels and releases the frame', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  await page.addScriptTag({ content: stripTypeScriptTypes(read('runtime/engine-pages.ts')).replaceAll('export ', '') });
  const result = await page.evaluate(
    async ({ html, shim }) => {
      const drawer = pageDrawer(
        () => {
          throw new Error('unexpected URL');
        },
        shim,
        html,
      );
      const canvas = document.createElement('canvas');
      canvas.width = 430;
      canvas.height = 250;
      const g = canvas.getContext('2d')!;
      const sample = async (frame: number) => {
        const { drawn, errors } = await drawer.draw(
          [
            {
              key: 'device',
              src: 'packages/@moga/product-ui/pages/device-3d.html',
              css: [860, 500],
              width: 430,
              height: 250,
              scale: 0.5,
              frame,
              t: frame / 30,
              fps: 30,
              owed: true,
              state: { duration: 6, params: { demo: 1 } },
            },
          ],
          15000,
        );
        if (!drawn.length) throw new Error(JSON.stringify(errors));
        const bitmap = drawn[0]!.bitmap;
        g.clearRect(0, 0, 430, 250);
        g.drawImage(bitmap, 0, 0);
        bitmap.close();
        return g.getImageData(0, 0, 430, 250).data;
      };
      const opening = await sample(3);
      const a = await sample(30);
      const b = await sample(120);
      const back = await sample(30);
      const iframe = document.querySelector('iframe')!;
      const isolated = iframe.contentDocument === null && iframe.getAttribute('sandbox') === 'allow-scripts';
      drawer.dispose();
      let first = 0,
        second = 0,
        changed = 0;
      for (let i = 3; i < a.length; i += 4) {
        if (a[i]! > 128) first++;
        if (b[i]! > 128) second++;
        if (Math.abs(a[i]! - b[i]!) > 128) changed++;
      }
      const alpha = (data: Uint8ClampedArray) => data.reduce((max, v, i) => (i % 4 === 3 ? Math.max(max, v) : max), 0);
      const marker = back.slice(-430 * 4, -430 * 4 + 32 * 4);
      return {
        opening: alpha(opening),
        stable: alpha(a),
        marker: alpha(marker),
        back: back.every((v, i) => Math.abs(v - a[i]!) <= 1),
        first,
        second,
        changed,
        isolated,
        released: !document.querySelector('iframe,canvas'),
      };
    },
    {
      html: `<!doctype html><device-3d><canvas width="860" height="504"></canvas></device-3d>
      <script>
        const canvas = document.querySelector('device-3d canvas');
        const g = canvas.getContext('2d');
        moga.onFrame(t => {
          g.clearRect(0, 0, 860, 504);
          canvas.style.opacity = String(Math.min(1, t * 2));
          g.fillRect(t < 2 ? 20 : 360, 50, 240, 180);
          g.fillRect(0, 500, 64, 4);
        });
      </script>`,
      shim: read('engine/src/outside/shim.js'),
    },
  );
  assert.ok(result.opening > 0 && result.opening < 255 && result.stable === 255 && result.marker === 0 && result.back, JSON.stringify(result));
  assert.ok(result.isolated && result.released);
  assert.ok(result.first > 1000 && result.second > 1000 && result.changed > 100, JSON.stringify(result));
});
