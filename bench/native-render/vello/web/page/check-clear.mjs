// Presenting alone: the page clears its canvas red with WebGPU; prints console and whether the device lives on.
import { chromium } from 'playwright';
const b = await chromium.launch({
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'],
});
const p = await b.newPage();
p.on('console', (m) => console.log('console:', m.text().slice(0, 300)));
await p.goto('http://localhost:8787/?clear=1');
await p.waitForFunction(() => window.PREVIEW && window.PREVIEW.ready, null, { timeout: 60000 });
await p.waitForTimeout(1500);
await p.screenshot({ path: '/tmp/wg-clear.png' });
await b.close();
