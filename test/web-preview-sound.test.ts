// A sound in the web version's preview is heard (DP9). The preview is the engine's page in a frame with no origin of its
// own, which a browser lets start no sound, so it hands its sounds to the app to play (runtime/sound.ts hand,
// studio/features/stage-sound.ts) by an address the app can read: a blob:null/… URL is one it cannot fetch, and every
// sound in a project once played silent on the web.
// The same frame asks for the list of the shipped faces beside it (runtime/stage-faces.ts), which the tab's service worker
// answers (web/src/sw.ts): without it no word in a shipped face was drawn.
// Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-sound-'));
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
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
after(async () => {
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// as a browser is for a person: a page starts sound only after a tap in it (CHROMIUM=<path> picks the browser)
const browser = await launchChromium({
  args: ['--autoplay-policy=user-gesture-required'],
});
after(() => browser.close());

type Said = { type: string; voices?: { url: string }[]; drawn?: { element: string; box: { w: number } }[] };
type StageOf = { openStage(name: string): Promise<{ send(m: object): void; heard(type: string): Promise<Said> }> };
/** In the page: the engine's page framed as the Studio's web view does, with composition `name` loaded. */
async function openStage(name: string) {
  // as the Studio's web view loads the stage: a frame with no origin, which asks for the files it reads (preview-stage.ts)
  const html = await (await fetch('/runtime/engine-stage.html')).text();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.srcdoc = html.replace(/<head>/i, `<head><base href="${location.origin}/runtime/engine-stage.html">`);
  const said: Said[] = [];
  const heard = (type: string) =>
    new Promise<(typeof said)[number]>((ok, fail) => {
      const end = Date.now() + 20_000;
      const look = () => {
        const m = said.find((x) => x.type === type);
        if (m) ok(m);
        else if (Date.now() > end) fail(new Error(`no ${type}: ${said.map((x) => x.type).join(', ')}`));
        else setTimeout(look, 50);
      };
      look();
    });
  const send = (m: object) => frame.contentWindow!.postMessage(JSON.stringify(m), '*');
  addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || typeof e.data !== 'string') return;
    const m = JSON.parse(e.data);
    said.push(m);
    if (m.type !== 'fetch') return;
    void fetch('/' + m.url, m.range ? { headers: { range: m.range } } : {}).then(async (r) => {
      const headers = Object.fromEntries(['content-range', 'content-type'].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)]] : [])));
      let bin = '';
      for (const b of new Uint8Array(await r.arrayBuffer())) bin += String.fromCharCode(b);
      send({ type: 'fetched', id: m.id, status: r.status, headers, data: btoa(bin) });
    });
  });
  document.body.appendChild(frame);
  await heard('hello');
  send({ type: 'load', tsx: `compositions/${name}.tsx`, theme: 'light', seq: 1 });
  await heard('loaded');
  return { send, heard };
}
const started = async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  await page.evaluate(`globalThis.openStage = ${openStage.toString()}`);
  return page;
};

test("a sound in the preview is handed to the app as a file it can read, not the frame's own blob: URL", { timeout: 120_000 }, async () => {
  const page = await started();
  const r = await page.evaluate(async () => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    // a second of a 440 Hz tone, as a 16-bit mono WAV
    const rate = 8000,
      n = rate;
    const wav = new DataView(new ArrayBuffer(44 + n * 2));
    const text = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    wav.setUint32(4, 36 + n * 2, true);
    text(8, 'WAVEfmt ');
    wav.setUint32(16, 16, true);
    wav.setUint16(20, 1, true);
    wav.setUint16(22, 1, true);
    wav.setUint32(24, rate, true);
    wav.setUint32(28, rate * 2, true);
    wav.setUint16(32, 2, true);
    wav.setUint16(34, 16, true);
    text(36, 'data');
    wav.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), true);
    let bin = '';
    for (const b of new Uint8Array(wav.buffer)) bin += String.fromCharCode(b);
    const tone = await op('import_file', { name: 'tone.wav', data: btoa(bin) });
    const put = await op('put_composition', {
      name: 'sound-check',
      tsx: `export default <Composition id="sound-check" width={320} height={180} fps={30} duration={1}><Audio id="tone" src="${tone.result.src}" /></Composition>;`,
    });
    if (!put.ok) throw new Error(JSON.stringify(put));
    const { send, heard } = await (globalThis as unknown as StageOf).openStage('sound-check');
    // no tap reached the frame, so its sound may not start: it hands the sounds over
    send({ type: 'play', t: 0 });
    const sound = await heard('sound');
    const url = sound.voices?.[0]?.url ?? '';
    // what the app does with it (preview-stage.ts fromHere, then stage-sound.ts load)
    const read = await fetch(url).then(
      (x) => (x.ok ? x.arrayBuffer().then((b) => b.byteLength) : -x.status),
      (e: Error) => e.message,
    );
    return { url, read };
  });
  assert.equal(r.url, new URL('media/tone.wav', base).href);
  assert.equal(r.read, 44 + 8000 * 2);
});

test('words in the shipped faces are drawn in the preview', { timeout: 120_000 }, async () => {
  const page = await started();
  const widths = await page.evaluate(async () => {
    const tsx = `export default <Composition id="words" width={320} height={180} fps={30} duration={1}>
      <Text id="latin" text="Words" x={160} y={50} size={32} color="#ffffff" />
      <Text id="chinese" text="文字" x={160} y={120} size={32} color="#ffffff" />
    </Composition>;`;
    const put = await (
      await fetch('/api/ops/put_composition', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'words', tsx }),
      })
    ).json();
    if (!put.ok) throw new Error(JSON.stringify(put));
    const { send, heard } = await (globalThis as unknown as StageOf).openStage('words');
    send({ type: 'drawn', seq: 1, t: 0 });
    return Object.fromEntries((await heard('drawn')).drawn!.map((d) => [d.element, d.box.w]));
  });
  assert.ok(widths.latin! > 32, JSON.stringify(widths));
  assert.ok(widths.chinese! > 32, JSON.stringify(widths));
});
