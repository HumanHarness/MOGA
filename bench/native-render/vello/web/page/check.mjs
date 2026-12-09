// Loads the prototype preview page in headless Chromium with WebGPU on SwiftShader and reports draw times.
import { chromium } from 'playwright';
const b = await chromium.launch({
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-webgpu-adapter=swiftshader',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
  ],
});
const p = await b.newPage({ viewport: { width: 1320, height: 860 } });
p.on('console', (m) => console.log('console:', m.text().slice(0, 300)));
await p.goto('http://localhost:8787/');
await p.waitForFunction(() => window.PREVIEW && (window.PREVIEW.ready || window.PREVIEW.error), null, { timeout: 120000 });
console.log(JSON.stringify(await p.evaluate(() => ({ ...window.PREVIEW, drawMs: window.PREVIEW.drawMs.map((x) => +x.toFixed(1)) }))));
await p.screenshot({ path: '/tmp/wg0.png' });
await p.fill('#t', '60');
await p.dispatchEvent('#t', 'input');
await p.waitForTimeout(500);
await p.screenshot({ path: '/tmp/wg60.png' });
const red = await p.evaluate(() => {
  window.stage.clear(1, 0, 0);
  return window.grab(-1);
});
(await import('node:fs')).writeFileSync('/tmp/wg-red.png', Buffer.from(red.split(',')[1], 'base64'));
const snap = await p.evaluate(async () => {
  window.grab(60);
  const px = await window.stage.snapshot();
  const cv = new OffscreenCanvas(1920, 1080);
  cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), 1920, 1080), 0, 0);
  const b = await cv.convertToBlob();
  return 'x,' + btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer())));
});
(await import('node:fs')).writeFileSync('/tmp/wg60-snap.png', Buffer.from(snap.split(',')[1], 'base64'));
const url = await p.evaluate(() => window.grab(60));
(await import('node:fs')).writeFileSync('/tmp/wg60-grab.png', Buffer.from(url.split(',')[1], 'base64'));
console.log(JSON.stringify(await p.evaluate(() => window.PREVIEW.drawMs.map((x) => +x.toFixed(1)))));
await b.close();
