// The stage answers every load (runtime/host.ts), so the preview never says "Loading the preview…" forever. Driven the
// way the web Studio's preview drives it (studio/features/preview.tsx): a frame, the document handed in with its media
// inlined. A video clip on the frame shown that cannot play (bytes that do
// not decode) or never arrives (a browser that defers media in a background tab, simulated by a MediaSource that never
// gets data) used to hold the answer back for good. Needs Chromium, so it runs in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Page } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { createHandler } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const server = await listen(createStageHandler(ctx.project), 0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

const doc = (src: string) => ({
  version: 1,
  meta: { width: 320, height: 180, fps: 30, theme: 'light' },
  scenes: [
    {
      id: 'one',
      start: 0,
      end: 2,
      layers: [{ id: 'clip', type: 'video', props: { src, in: 0, start: 0, x: 160, y: 90, w: 320, h: 180 } }],
    },
  ],
});

type Answer = { type: string; seq?: number; message?: string };
/** A host page with the stage in a frame; `answers` collects what the stage says. */
async function host(): Promise<{ page: Page; stalled: string }> {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  // any page of the stage server's origin hosts the frame (a 404 is fine)
  await page.goto(`${base}/host`);
  await page.evaluate(() => {
    const w = window as unknown as { answers: Answer[]; send(m: object): void };
    w.answers = [];
    const f = document.createElement('iframe');
    f.id = 'stage';
    f.style.cssText = 'width:320px;height:180px;border:0';
    f.src = '/runtime/stage.html';
    addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
    w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
    document.body.appendChild(f);
  });
  await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
  // a clip URL, made in the stage's own page, that never gets a byte (a MediaSource with no source buffer) and never errors
  const stalled = await page.evaluate(() => {
    const w = (document.getElementById('stage') as HTMLIFrameElement).contentWindow as Window & typeof globalThis;
    return w.URL.createObjectURL(new w.MediaSource());
  });
  return { page, stalled };
}

/** Loads the document with the playhead on the clip; resolves with the stage's answer to that load. */
async function load(page: Page, src: string, seq: number): Promise<Answer> {
  await page.evaluate(
    ({ d, seq }) => {
      const w = window as unknown as { send(m: object): void };
      w.send({ type: 'frame', t: 1 });
      w.send({ type: 'load', composition: 'clip', theme: 'light', seq, doc: d, tokens: {} });
    },
    { d: doc(src), seq },
  );
  const h = await page.waitForFunction(
    (seq) => (window as unknown as { answers: Answer[] }).answers.find((m) => (m.type === 'loaded' || m.type === 'error') && m.seq === seq),
    seq,
    { timeout: 10000 },
  );
  return (await h.jsonValue()) as Answer;
}

test('a clip whose bytes do not decode does not hold the load', async () => {
  const { page } = await host();
  const a = await load(page, 'data:video/webm;base64,AAAAAAAAAAAAAAAA', 1);
  assert.equal(a.type, 'loaded', a.message);
  await page.close();
});

test('a clip that never arrives does not hold the load', async () => {
  const { page, stalled } = await host();
  const a = await load(page, stalled, 7);
  assert.equal(a.type, 'loaded', a.message);
  assert.equal(a.seq, 7, 'the answer names the load it answers');
  await page.close();
});

test('a load that fails is answered with an error naming it', async () => {
  const { page } = await host();
  // no document and no stage server route for it: the stage cannot open it
  await page.evaluate(() => (window as unknown as { send(m: object): void }).send({ type: 'load', composition: 'no-such-composition', seq: 3 }));
  const h = await page.waitForFunction(
    () => (window as unknown as { answers: Answer[] }).answers.find((m) => m.type === 'error' || m.type === 'loaded'),
    null,
    {
      timeout: 10000,
    },
  );
  const a = (await h.jsonValue()) as Answer;
  assert.equal(a.type, 'error');
  assert.equal(a.seq, 3);
  await page.close();
});

// A stage handed in as HTML with the server as its base (a WebView given a base URL; the served web Studio's preview,
// an about:srcdoc frame) is at about:srcdoc but reads the server's files by its base. A code layer that imports a
// library from the project's media (examples/code's three.js knot) found nothing there and stayed blank.
test('a code layer of a stage loaded as HTML reads its media by the page’s base', async () => {
  const code = createContext(tmpProject('code'));
  const s = await listen(createStageHandler(code.project), 0);
  const at = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.goto(`${at}/host`);
    const html = (await (await fetch(`${at}/runtime/stage.html`)).text()).replace('<head>', `<head><base href="${at}/runtime/stage.html">`);
    await page.evaluate((html) => {
      const w = window as unknown as { answers: Answer[]; send(m: object): void };
      w.answers = [];
      const f = document.createElement('iframe');
      f.id = 'stage';
      f.style.cssText = 'width:640px;height:360px;border:0';
      f.srcdoc = html;
      addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
      w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
      document.body.appendChild(f);
    }, html);
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
    await page.evaluate(() => {
      const w = window as unknown as { send(m: object): void };
      w.send({ type: 'frame', t: 2 });
      w.send({ type: 'load', composition: 'code', theme: 'light', seq: 1 });
    });
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'loaded' && m.seq === 1), null, {
      timeout: 30000,
    });
    // the knot's page imported three.js from /media/ and drew by its own seek. The layer marks how it drove the page
    // once the page answers its first seek, which on a busy machine (the render tests run beside each other) can come
    // after the stage says loaded: wait for the mark, then read it
    const knot = page.frameLocator('#stage').locator('[data-layer="knot"] iframe[data-drive]');
    await knot.waitFor({ state: 'attached', timeout: 30000 });
    const drive = await knot.evaluate((f) => (f as HTMLIFrameElement).dataset.drive);
    assert.equal(drive, 'seek', 'the three.js page loaded its library from the project’s media');
  } finally {
    await page.close();
    s.close();
  }
});

// NSH's web target on `moga serve` hands the stage in the same way (an about:srcdoc frame, no origin of its own, the
// server as its base). Since #685 a page of no origin asked for no footage, so every video layer there was black: a
// stage that fetched its document from its server asks that server for footage stills too. The web version's stage,
// handed its document, still asks for none (its /footage is a 404 across origins).
test('a stage loaded as HTML on a stage server shows its video layers; one handed its document asks no server', async () => {
  const clips = createContext(tmpProject());
  const dir = clips.project.dir;
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x180:rate=30:duration=1',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'media', 'clip.mp4'),
  ]);
  fs.writeFileSync(path.join(dir, 'compositions', 'clip.json'), JSON.stringify(doc('/media/clip.mp4')));
  // as `moga serve` serves it: open across origins, which a frame of no origin needs for its module scripts
  const s = await listen(createHandler(clips.project, { ctx: clips }), 0);
  const at = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  const html = (await (await fetch(`${at}/runtime/stage.html`)).text()).replace('<head>', `<head><base href="${at}/runtime/stage.html">`);
  const run = async (load: object) => {
    const page = await browser.newPage({
      viewport: { width: 640, height: 400 },
    });
    const footage: string[] = [];
    page.on('request', (r) => r.url().includes('/footage?') && footage.push(r.url()));
    await page.goto(`${at}/host`);
    await page.evaluate((html) => {
      const w = window as unknown as {
        answers: Answer[];
        send(m: object): void;
      };
      w.answers = [];
      const f = document.createElement('iframe');
      f.id = 'stage';
      f.style.cssText = 'width:320px;height:180px;border:0';
      // sandboxed as NSH's web view is: no origin of its own
      f.sandbox.add('allow-scripts');
      f.srcdoc = html;
      addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
      w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
      document.body.appendChild(f);
    }, html);
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
    await page.evaluate((load) => {
      const w = window as unknown as { send(m: object): void };
      w.send({ type: 'frame', t: 0.5 });
      w.send({ ...load, type: 'load', theme: 'light', seq: 1 });
    }, load);
    await page.waitForFunction(
      () => (window as unknown as { answers: Answer[] }).answers.some((m) => m.seq === 1 && (m.type === 'loaded' || m.type === 'error')),
      null,
      {
        timeout: 30000,
      },
    );
    const answer = await page.evaluate(() => (window as unknown as { answers: Answer[] }).answers.find((m) => m.seq === 1 && m.type !== 'progress')!);
    assert.equal(answer.type, 'loaded', answer.message);
    return {
      page,
      footage,
      stage: page.frames().find((f) => f !== page.mainFrame())!,
    };
  };
  try {
    const own = await run({ composition: 'clip' });
    // the still for the frame shown arrives and is in the layer
    await own.stage.waitForFunction(
      () => {
        const img = document.querySelector<HTMLImageElement>('[data-layer="clip"] img');
        return !!img && img.complete && img.naturalWidth > 0;
      },
      null,
      { timeout: 30000 },
    );
    assert.ok(own.footage.length > 0, 'the stage asked its server for footage');
    await own.page.close();

    const handed = await run({
      composition: 'clip',
      doc: doc('/media/clip.mp4'),
    });
    await handed.page.waitForTimeout(1000);
    assert.deepEqual(handed.footage, [], 'a stage handed its document asks no server for footage');
    await handed.page.close();
  } finally {
    s.close();
  }
});
