// A video export in the tab that is cut off (docs/decisions/web.md#export-parts): the tab closed, its composition
// changed meanwhile, a second tab, storage full. Whatever cuts it off, the parts that were made stay in browser storage,
// the same export asked for again makes only the rest, and the film is the one an uninterrupted export makes: the same
// frames, each once and in its place, and the same sound.
// A part holds two minutes of work; here the kernel worker's clock runs so fast that each ends at its first keyframe.
// Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one, built with engine/pkg).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { BrowserContext, Page } from 'playwright';
import { ffmpeg } from '../ops/ffmpeg.ts';
import type { Unfinished } from '../ops/render.ts';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const need = { skip: !fs.existsSync(path.join(repo, 'engine/pkg/moga_gpu_bg.wasm')) && 'needs engine/pkg built', timeout: 180_000 };
const FPS = 30;
const SECONDS = 8;
const FRAMES = FPS * SECONDS;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-export-resume-'));
let server: Awaited<ReturnType<typeof preview>>;
let browser: Awaited<ReturnType<typeof launchChromium>>;
const tone = path.join(tmp, 'tone.wav');
const photo = path.join(tmp, 'photo.png');

before(async () => {
  if (need.skip) return;
  const made = spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${SECONDS}`, '-ac', '2', tone]);
  assert.equal(made.status, 0, made.stderr?.toString());
  const shot = spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=80x40', '-frames:v', '1', photo]);
  assert.equal(shot.status, 0, shot.stderr?.toString());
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
  server = await preview({
    configFile: path.join(repo, 'web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
    preview: { port: 0, host: '127.0.0.1' },
  });
  browser = await launchChromium();
});
after(async () => {
  await browser?.close();
  await server?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A bar that crosses the frame, so that every frame is another picture; `more` goes in beside it. */
const film = (more = '') => `export default (
  <Composition id="film" width={320} height={180} fps={${FPS}} duration={${SECONDS}} background="#f4f1ea">
    <Rect id="bar" w={60} h={24} x={[{ at: 0, value: 30, ease: 'linear' }, { at: ${SECONDS}, value: 290 }]} y={90} fill="#3050c8" />
    <Audio id="tone" src="media/tone.wav" volume={0.5} />${more}
  </Composition>
);
`;

const op = async (page: Page, name: string, body: object, at = '') =>
  (await page.evaluate(
    async ([name, body, at]) =>
      (await fetch(`${at}/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(),
    [name, body, at] as const,
  )) as { ok: boolean; result: any; error?: string; code?: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
const started = (page: Page) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 60_000 });

async function tab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto(server.resolvedUrls!.local[0]!);
  await started(page);
  for (const worker of page.workers())
    await worker.evaluate(() => {
      const now = performance.now.bind(performance);
      performance.now = () => now() * 1000;
    });
  return page;
}
/** Writes a project file to browser storage, as another program would. */
const store = (page: Page, rel: string, body: string) =>
  page.evaluate(
    async ([rel, body]) => {
      let d = await navigator.storage.getDirectory();
      const parts = ['moga', 'project', ...rel.split('/')];
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(body);
      await w.close();
    },
    [rel, body] as const,
  );
/** Every file in browser storage. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    const go = async (d: FileSystemDirectoryHandle, at: string) => {
      for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>)
        if (h.kind === 'directory') await go(h as FileSystemDirectoryHandle, `${at}${name}/`);
        else out.push(at + name);
    };
    await go(await navigator.storage.getDirectory(), '');
    return out;
  });
/** What an export keeps while it is made: its folder's files, and the MOGA home's word of it. */
const kept = async (page: Page) => (await stored(page)).filter((f) => /\.export\/|\/exports\//.test(f));
/** A file of the project as browser storage has it, on this disk. */
async function taken(page: Page, rel: string): Promise<string> {
  const b64 = await page.evaluate(async (rel) => {
    let d = await navigator.storage.getDirectory();
    const parts = ['moga', 'project', ...rel.split('/')];
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    const bytes = new Uint8Array(await (await (await d.getFileHandle(parts.at(-1)!)).getFile()).arrayBuffer());
    let bin = '';
    for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return btoa(bin);
  }, rel);
  const file = path.join(tmp, `${crypto.randomUUID()}${path.extname(rel)}`);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
}

/** A browser with a project that has the film in it. */
async function opened(more?: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await tab(context);
  for (const file of [tone, photo]) {
    const r = await op(page, 'import_file', { name: path.basename(file), data: fs.readFileSync(file).toString('base64') });
    assert.ok(r.ok, r.error);
  }
  await page.waitForTimeout(1000);
  await store(page, 'compositions/film.tsx', film(more));
  await page.close();
  return { context, page: await tab(context) };
}

type Asked = { out: string; unfinished?: 'continue' | 'restart'; encode?: object; transparent?: boolean };
const render = (page: Page, asked: Asked) => op(page, 'render', { composition: 'film', quality: 'final', ...asked, background: true });
/** A render, once it has ended. */
async function rendered(page: Page, asked: Asked) {
  const { ok, result, error } = await render(page, asked);
  assert.ok(ok, error);
  return (await op(page, 'jobs', { job: result.id, wait: true })).result;
}
const partsOf = async (page: Page) => (await kept(page)).filter((f) => /\/\d+-\d+\.json$/.test(f));
type Held = { hold?: boolean; made?: boolean; goOn?: () => void };
/** A render that has made one part and waits before the next, once browser storage has the part's note: it cannot end
 * meanwhile, however fast this machine is. `goOn` lets it go on. */
async function begun(page: Page, asked: Asked): Promise<{ id: string; goOn: () => Promise<unknown> }> {
  const had = (await partsOf(page)).length;
  // between two parts an export asks what room there is (web/src/export-run.ts storable), and waits there
  for (const worker of page.workers())
    await worker.evaluate(() => {
      const held = globalThis as Held;
      const get = FileSystemDirectoryHandle.prototype.getFileHandle;
      held.hold = true;
      FileSystemDirectoryHandle.prototype.getFileHandle = async function (name, o) {
        if (/^\d{8}\./.test(name)) held.made = true;
        if (name.startsWith('.room.') && held.hold && held.made) await new Promise<void>((resolve) => (held.goOn = resolve));
        return get.call(this, name, o);
      };
    });
  const { ok, result, error } = await render(page, asked);
  assert.ok(ok, error);
  while ((await partsOf(page)).length <= had) {
    const job = (await op(page, 'jobs', { job: result.id })).result;
    assert.equal(job.status, 'running', `it ended before a part of it was stored: ${job.error}`);
    await page.waitForTimeout(20);
  }
  const goOn = () =>
    Promise.all(
      page.workers().map((worker) =>
        worker.evaluate(() => {
          (globalThis as Held).hold = false;
          (globalThis as Held).goOn?.();
        }),
      ),
    );
  return { id: result.id, goOn };
}
const unfinished = async (page: Page): Promise<Unfinished[]> => (await op(page, 'unfinished_exports', {})).result;

const run = (args: string[]) => {
  const r = spawnSync(ffmpeg(), ['-v', 'error', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
/** When each picture of a film shows, and where its bar stands then (the mean column of the blue in it). */
function bars(file: string): { at: number; bar: number }[] {
  const times = run(['-i', file, '-map', '0:v', '-f', 'framecrc', '-'])
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => Number(l.split(',')[2]));
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-map', '0:v', '-vf', 'format=gray,crop=320:1:0:90', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  return times.map((at, n) => {
    let [sum, weight] = [0, 0];
    for (let x = 0; x < 320; x++) {
      const dark = Math.max(0, 200 - r.stdout[n * 320 + x]!);
      sum += dark * x;
      weight += dark;
    }
    return { at, bar: sum / weight };
  });
}
/** The film has every frame once, in its place, and its whole sound. */
function whole(file: string, like: string) {
  const [got, want] = [bars(file), bars(like)];
  assert.equal(got.length, FRAMES);
  assert.deepEqual(
    got.map((f) => f.at),
    want.map((f) => f.at),
    'each at its time',
  );
  const step = (290 - 30) / FRAMES;
  got.forEach((f, n) => assert.ok(Math.abs(f.bar - want[n]!.bar) < step / 2, `frame ${n}: its bar at ${f.bar}, not ${want[n]!.bar}`));
  const sound = (f: string) => run(['-i', f, '-map', '0:a', '-f', 'md5', '-']);
  assert.equal(sound(file), sound(like), 'the same sound');
}

test('an export goes on after its tab is closed, and makes the film an uninterrupted one makes', need, async () => {
  const { context, page } = await opened();
  assert.equal((await rendered(page, { out: 'out/whole.mp4' })).status, 'done');
  assert.deepEqual(await kept(page), [], 'nothing is left of an export that ended');

  await begun(page, { out: 'out/film.mp4' });
  await page.close();
  const again = await tab(context);
  const [cut, ...more] = await unfinished(again);
  assert.deepEqual(more, []);
  assert.equal(cut!.out, 'out/film.mp4');
  assert.ok(cut!.done > 0 && cut!.done < FRAMES, `${cut!.done} frames kept`);
  const before = await partsOf(again);

  // cut off a second time: what was made the first time is still there, and is not made again
  await begun(again, { out: 'out/film.mp4' });
  await again.close();
  const last = await tab(context);
  for (const part of before) assert.ok((await partsOf(last)).includes(part), `${part} is kept`);
  const job = await rendered(last, { out: 'out/film.mp4' });
  assert.equal(job.status, 'done', job.error);
  assert.ok(job.result.cached >= cut!.done, `${job.result.cached} frames of the ${cut!.done} kept were not made again`);
  assert.equal(job.result.rendered + job.result.cached, FRAMES);
  whole(await taken(last, 'out/film.mp4'), await taken(last, 'out/whole.mp4'));
  assert.deepEqual(await unfinished(last), []);
  assert.deepEqual(await kept(last), []);
  await context.close();
});

test('one tab writes an export: a second is refused, and goes on with it once the first is closed', need, async () => {
  const { context, page } = await opened();
  const other = await tab(context);
  await begun(page, { out: 'out/film.mp4' });
  const refused = await rendered(other, { out: 'out/film.mp4' });
  assert.deepEqual([refused.status, refused.code], ['failed', 'export/busy']);
  assert.deepEqual(await unfinished(other), [], 'one being written is not an unfinished one');
  await page.close();
  await other.waitForFunction(async () => !(await navigator.locks.query()).held?.some((l) => l.name?.startsWith('moga-export-')));
  // the other tab hears of the last part a moment after storage has it
  while (!(await unfinished(other)).length) await other.waitForTimeout(50);
  const [cut] = await unfinished(other);
  assert.ok(cut!.done > 0, 'the parts of the closed tab');
  assert.equal((await rendered(other, { out: 'out/film.mp4' })).status, 'done');
  assert.equal(bars(await taken(other, 'out/film.mp4')).length, FRAMES);
  await context.close();
});

test('an export whose composition has changed since is refused, and finished as it was when asked', need, async () => {
  const { context, page } = await opened();
  await begun(page, { out: 'out/film.mp4' });
  await store(page, 'compositions/film.tsx', film('\n    <Rect id="new" w={320} h={40} x={160} y={20} fill="#000000" />'));
  await page.close();
  const again = await tab(context);
  const refused = await rendered(again, { out: 'out/film.mp4' });
  assert.deepEqual([refused.status, refused.code], ['failed', 'export/changed'], String(refused.error));
  assert.equal((await unfinished(again)).length, 1, 'refused, it is still there');
  const top = (file: string) => {
    const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-map', '0:v', '-vf', 'crop=320:8:0:10,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    return [...r.stdout];
  };
  assert.equal((await rendered(again, { out: 'out/film.mp4', unfinished: 'continue' })).status, 'done');
  const was = top(await taken(again, 'out/film.mp4'));
  assert.equal(was.length, FRAMES);
  assert.ok(
    was.every((v) => v > 128),
    'no frame has what was added later',
  );
  await context.close();
});

test('every frame is drawn with what the media was said to be recorded in when the export began', need, async () => {
  const { context, page } = await opened('\n    <Image id="photo" src="media/photo.png" w={80} h={40} x={270} y={150} />');
  const grey = (file: string) => {
    const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-map', '0:v', '-vf', 'crop=40:20:250:140,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    return [...r.stdout];
  };
  assert.equal((await rendered(page, { out: 'out/before.mp4' })).status, 'done');
  const was = grey(await taken(page, 'out/before.mp4'))[0]!;
  await begun(page, { out: 'out/film.mp4' });
  await page.close();
  const again = await tab(context);
  const said = await op(again, 'interpret_media', { media: 'media/photo.png', colour: 'slog3-sgamut3cine' });
  assert.ok(said.ok, said.error);
  const refused = await rendered(again, { out: 'out/film.mp4' });
  assert.deepEqual([refused.status, refused.code], ['failed', 'export/changed'], String(refused.error));
  const job = await rendered(again, { out: 'out/film.mp4', unfinished: 'continue' });
  assert.equal(job.status, 'done', job.error);
  const got = grey(await taken(again, 'out/film.mp4'));
  assert.equal(got.length, FRAMES);
  assert.ok(
    got.every((v) => Math.abs(v - was) <= 2),
    `${Math.min(...got)} to ${Math.max(...got)}, as ${was} before`,
  );
  const after = await rendered(again, { out: 'out/after.mp4' });
  assert.equal(after.status, 'done', after.error);
  assert.ok(Math.abs(grey(await taken(again, 'out/after.mp4'))[0]! - was) > 10, 'what it was recorded in shows');
  await context.close();
});

test('a transparent WebM is put together from its parts with its alpha', need, async () => {
  const { context, page } = await opened();
  const job = await rendered(page, { out: 'out/film.webm', transparent: true });
  assert.equal(job.status, 'done', job.error);
  const file = await taken(page, 'out/film.webm');
  const r = spawnSync(ffmpeg(), [
    '-v',
    'error',
    '-c:v',
    'libvpx-vp9',
    '-i',
    file,
    '-map',
    '0:v',
    '-vf',
    'alphaextract,crop=8:8:0:0,scale=1:1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    '-',
  ]);
  assert.equal(r.stdout.length, FRAMES);
  assert.ok(
    r.stdout.every((v) => v < 16),
    'clear beside the bar in every frame',
  );
  await context.close();
});

test('a project deleted between two parts of its export stays deleted', need, async () => {
  const { context, page } = await opened();
  const starter = (await op(page, 'list_projects', {})).result.find((p: { dir: string }) => p.dir === '/moga/project');
  const other = (await op(page, 'new_project', { name: 'Other' })).result;
  // it waits where no file of the export is being made
  const { goOn } = await begun(page, { out: 'out/film.mp4', encode: { audioCodec: 'none' } });
  assert.equal((await kept(page)).filter((f) => /\/\d+[^/]*\.mp4$/.test(f)).length, 1);
  const deleted = await op(page, 'delete_project', { id: starter.id, trash: false, close: true }, `/p/${other.id}`);
  assert.ok(deleted.ok, deleted.error);
  await goOn();
  await page.waitForFunction(async () => !(await navigator.locks.query()).held?.some((l) => l.name?.startsWith('moga-export-')));
  // the mirror runs every second
  await page.waitForTimeout(2500);
  assert.deepEqual(
    (await stored(page)).filter((f) => f.startsWith('moga/project/')),
    [],
  );
  await context.close();
});

test('no part is made before storage has what the export is drawn from', need, async () => {
  const { context, page } = await opened();
  // storage refuses the copy of the sources, and takes everything else
  type Refusing = { refusing?: boolean };
  for (const worker of page.workers())
    await worker.evaluate(() => {
      const get = FileSystemDirectoryHandle.prototype.getDirectoryHandle;
      (globalThis as Refusing).refusing = true;
      FileSystemDirectoryHandle.prototype.getDirectoryHandle = async function (name, o) {
        if (name === 'source' && o?.create && (globalThis as Refusing).refusing) throw new DOMException('refused', 'InvalidStateError');
        return get.call(this, name, o);
      };
    });
  const ended = await rendered(page, { out: 'out/film.mp4' });
  assert.deepEqual([ended.status, ended.done], ['failed', 0], String(ended.error));
  assert.deepEqual(await unfinished(page), []);
  for (const worker of page.workers()) await worker.evaluate(() => void ((globalThis as Refusing).refusing = false));
  const done = await rendered(page, { out: 'out/film.mp4' });
  assert.equal(done.status, 'done', done.error);
  assert.equal(bars(await taken(page, 'out/film.mp4')).length, FRAMES);
  await context.close();
});

test('with storage full an export stops, says so, and keeps its parts to go on from', need, async () => {
  const { context, page } = await opened();
  const cdp = await context.newCDPSession(page);
  const origin = new URL(page.url()).origin;
  const { id, goOn } = await begun(page, { out: 'out/film.mp4' });
  const { usage } = await page.evaluate(() => navigator.storage.estimate());
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: usage! + 1000 });
  await goOn();
  const ended = (await op(page, 'jobs', { job: id, wait: true })).result;
  assert.deepEqual([ended.status, ended.code], ['failed', 'export/disk'], String(ended.error));
  const [cut] = await unfinished(page);
  assert.ok(cut!.done > 0);
  // no more room: said before anything is drawn
  const refused = await rendered(page, { out: 'out/film.mp4' });
  assert.deepEqual([refused.code, refused.done], ['export/disk', 0]);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin });
  const done = await rendered(page, { out: 'out/film.mp4' });
  assert.equal(done.status, 'done', done.error);
  assert.equal(bars(await taken(page, 'out/film.mp4')).length, FRAMES);
  await context.close();
});
