// The engine asks for an <Html> component's pixels with the evaluated parameters and clock of the TSX frame.
// A standalone preview has one generated page. Restrict the route to its files and use the same shim as CEF.
import path from 'node:path';
import type { Page } from 'playwright';
import { PNG } from 'pngjs';
import type { PageWanted } from '../runtime/engine-pages.ts';
import { REPO } from './project.ts';

type Clock = { goto(frame: number, fps: number, state: unknown): void; shown(): number };

export async function componentPixels(page: Page, base: string, project: string, src: string) {
  if (!/^out\/tmp\/[a-f0-9-]+\/pages\/[a-z][\w.-]*\/index\.html$/.test(src)) throw new Error('invalid preview page');
  const target = new URL(src, base + '/');
  const folder = path.dirname(path.join(project, src));
  const tag = path.basename(folder);
  let last = -1;
  let failure = '';
  page.on('pageerror', (e) => {
    failure ||= e.message;
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().startsWith('moga:'))
      failure ||= m
        .text()
        .split('\n')[0]!
        .replace(/^moga: .*?failed: (?:Error: )?/, '');
  });
  await page.route(new URL('./', target).href + '*', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    if (!['index.html', 'component.js', 'host.js'].includes(file)) return route.abort();
    return route.fulfill({ path: path.join(folder, file), contentType: file.endsWith('.js') ? 'text/javascript' : 'text/html' });
  });
  await page.addInitScript({ path: path.join(REPO, 'engine/src/outside/shim.js') });
  return async (w: PageWanted) => {
    if (w.src !== src) throw new Error(`unexpected page ${w.src}`);
    const [width, height] = w.css;
    if (last < 0 || w.frame < last) {
      await page.setViewportSize({ width, height: height + 4 });
      await page.goto(target.href);
    }
    last = w.frame;
    await page.evaluate(({ frame, fps, state }) => (window as unknown as { __moga: Clock }).__moga.goto(frame, fps, state), {
      frame: w.frame,
      fps: w.fps,
      state: w.state,
    });
    // The page's timers and animation frames are virtual. Poll the shim from outside its clock.
    const start = Date.now();
    for (;;) {
      const n = await page.evaluate(() => (window as unknown as { __moga: Clock }).__moga.shown());
      if (failure || n === 65535 || n === 65534 || Date.now() - start > 20000)
        throw new Error(`<${tag}>: ${failure || 'frame ' + w.frame + ' did not settle'}`);
      if (n === w.frame + 1) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const png = PNG.sync.read(await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } }));
    if (png.width !== w.width || png.height !== w.height)
      throw new Error(`<${tag}>: unexpected page size ${png.width}×${png.height}, expected ${w.width}×${w.height}`);
    return png.data;
  };
}
