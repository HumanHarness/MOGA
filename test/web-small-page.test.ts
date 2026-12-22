// The web version exports an <Html> layer smaller than the clock strip its frames are told by (64 px,
// runtime/engine-pages.ts), at full size and in a smaller export: a real tab in Chromium writes the film and plays
// it back. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one, built with engine/pkg).
import { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { Page } from 'playwright';
import { test } from './slow-test.ts';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-small-page-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const film = `export default (
  <Composition id="small" width={640} height={360} fps={30} duration={0.2} background="#202020">
    <Html id="chip" src="pages/chip.html" x={100} y={100} w={48} h={48} />
    <Html id="card" src="pages/chip.html" x={400} y={200} w={200} h={120} />
  </Composition>
);
`;
// yellow on even frames, blue on odd ones
const chip = `<!doctype html><style>html,body{margin:0;height:100%}</style><body></body>
<script>window.seek = (t) => { document.body.style.background = Math.round(t * 30) % 2 ? '#3050c8' : '#ffd400'; };</script>`;

const op = (page: Page, name: string, body: object) =>
  page.evaluate(
    async ([name, body]) =>
      (await fetch(`/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(),
    [name, body] as const,
  );
const started = (page: Page) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });

/** The pixels at `points` in each frame of a film the tab wrote, and its size; the file is in browser storage within a second or two. */
const filmed = (page: Page, name: string, frames: number, points: [number, number][]) =>
  page.evaluate(
    async ({ name, frames, points }) => {
      let file: File | null = null;
      for (let i = 0; i < 100 && !file?.size; i++) {
        await new Promise((r) => setTimeout(r, 100));
        try {
          let d = await navigator.storage.getDirectory();
          for (const p of ['moga', 'project', 'out']) d = await d.getDirectoryHandle(p);
          file = await (await d.getFileHandle(name)).getFile();
        } catch {}
      }
      if (!file?.size) throw new Error(`${name} never reached browser storage`);
      const video = document.createElement('video');
      const when = (event: string) =>
        new Promise<void>((resolve, reject) => {
          video.addEventListener(event, () => resolve(), { once: true });
          video.addEventListener('error', () => reject(new Error(`${name}: ${video.error?.message}`)), { once: true });
        });
      const loaded = when('loadeddata');
      video.muted = true;
      video.src = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: 'video/mp4' }));
      await loaded;
      const size = [video.videoWidth, video.videoHeight];
      const g = new OffscreenCanvas(size[0]!, size[1]!).getContext('2d', { willReadFrequently: true })!;
      const rows: number[][][] = [];
      for (let f = 0; f < frames; f++) {
        const sought = when('seeked');
        video.currentTime = (f + 0.5) / 30;
        await sought;
        g.drawImage(video, 0, 0);
        rows.push(points.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)));
      }
      return { size, length: video.duration, rows };
    },
    { name, frames, points },
  );

const colour = ([red, green, blue]: number[]) =>
  blue! > 150 && red! < 110 ? 'blue' : red! > 200 && green! > 160 && blue! < 80 ? 'yellow' : red! < 60 && blue! < 60 ? 'ground' : `${red},${green},${blue}`;

let built: Promise<string> | undefined;
/** The built tab: MOGA_WEB_DIST, or one built here for both tests. */
const site = () => (built ??= buildSite());
async function buildSite(): Promise<string> {
  assert.ok(fs.existsSync(path.join(repo, 'engine/pkg/moga_gpu_bg.wasm')), 'needs engine/pkg: node scripts/engine-wasm.ts');
  const real = process.env.MOGA_WEB_DIST;
  const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
  if (!real) {
    const app = path.join(tmp, 'studio', 'stand-in');
    fs.mkdirSync(app, { recursive: true });
    fs.writeFileSync(
      path.join(app, 'index.html'),
      '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
    );
    fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
    process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
    await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
  }
  return dist;
}

/** A real tab whose project holds `files` as well. */
async function opened(t: { after(f: () => unknown): void }, files: Record<string, string>): Promise<Page> {
  const dist = await site();
  const server = await preview({
    configFile: path.join(repo, 'web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
    preview: { port: 0, host: '127.0.0.1' },
  });
  t.after(() => server.close());
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls!.local[0]!);
  await started(page);
  await page.waitForTimeout(1500);
  await page.evaluate(async (files) => {
    const root = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project');
    for (const [file, body] of Object.entries(files)) {
      const [dir, name] = file.split('/') as [string, string];
      const w = await (await (await root.getDirectoryHandle(dir, { create: true })).getFileHandle(name, { create: true })).createWritable();
      await w.write(body);
      await w.close();
    }
  }, files);
  await page.reload();
  await started(page);
  return page;
}

test('an <Html> layer under 64 px is in the exported film, at full size and in a smaller export', { timeout: 300_000 }, async (t) => {
  const page = await opened(t, { 'compositions/small.tsx': film, 'pages/chip.html': chip });
  // at a quarter, the layers are 12 and 50 px wide
  for (const scale of [1, 0.25]) {
    const out = `small-${scale * 100}.mp4`;
    const r = await op(page, 'render', { composition: 'small', quality: 'final', ...(scale === 1 ? {} : { scale }), out: `out/${out}` });
    assert.ok(r.ok, `scale ${scale}: ${JSON.stringify(r).slice(0, 600)}`);
    const points = [
      [100, 100],
      [400, 200],
      [20, 300],
    ].map(([x, y]) => [x! * scale, y! * scale] as [number, number]);
    const got = await filmed(page, out, 6, points);
    assert.deepEqual(got.size, [640 * scale, 360 * scale]);
    assert.ok(Math.abs(got.length - 0.2) < 0.02, `${got.length} s`);
    for (const [f, row] of got.rows.entries()) {
      const want = f % 2 ? 'blue' : 'yellow';
      assert.deepEqual(row.map(colour), [want, want, 'ground'], `scale ${scale}, frame ${f}`);
    }
  }
});

test('an <Html> layer is in a still, a look and the project cover, and one that cannot be drawn fails every time', { timeout: 300_000 }, async (t) => {
  const page = await opened(t, {
    'compositions/small.tsx': film,
    'compositions/broken.tsx': film.replaceAll('small', 'broken').replaceAll('chip.html', 'broken.html'),
    'pages/chip.html': chip,
    'pages/broken.html': '<!doctype html><script type="module" src="gone.js"></script>',
  });
  /** Whether a picture the tab wrote has a good part of it in the layer's yellow. */
  const yellow = (file: string) =>
    page.evaluate(async (file) => {
      let blob: Blob | null = null;
      for (let i = 0; i < 100 && !blob?.size; i++) {
        await new Promise((r) => setTimeout(r, 100));
        try {
          const parts = file.replace(/^.*\/project\//, '').split('/');
          let d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project');
          for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
          blob = await (await d.getFileHandle(parts.at(-1)!)).getFile();
        } catch {}
      }
      if (!blob?.size) throw new Error(`${file} never reached browser storage`);
      const b = await createImageBitmap(blob);
      const g = new OffscreenCanvas(b.width, b.height).getContext('2d')!;
      g.drawImage(b, 0, 0);
      const d = g.getImageData(0, 0, b.width, b.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i]! > 200 && d[i + 1]! > 160 && d[i + 2]! < 90) n++;
      return n / (b.width * b.height);
    }, file);
  const pictures = (r: { result?: unknown }) => [...new Set(JSON.stringify(r.result).match(/[^"]+\.(png|webp|jpg)/g) ?? [])];
  for (const [name, body] of [
    ['still', { composition: 'small', t: [0] }],
    ['look', { composition: 'small', t: [0] }],
    ['project_cover', { composition: 'small', t: 0 }],
  ] as const) {
    const r = await op(page, name, body);
    assert.ok(r.ok, `${name}: ${JSON.stringify(r).slice(0, 600)}`);
    const files = pictures(r);
    assert.ok(files.length, `${name} wrote a picture: ${JSON.stringify(r).slice(0, 600)}`);
    for (const f of files) assert.ok((await yellow(f)) > 0.05, `${name}: ${f} shows the layer`);
  }
  for (const turn of [1, 2])
    for (const [name, body] of [
      ['render', { composition: 'broken', quality: 'final', out: 'out/broken.mp4' }],
      ['still', { composition: 'broken', t: [0] }],
    ] as const) {
      const r = await op(page, name, body);
      assert.equal(r.ok, false, `${name}, time ${turn}`);
      assert.match(String(r.error), /pages\/broken\.html: the page imports pages\/gone\.js, which is not in the project/, `${name}, time ${turn}`);
    }
});
