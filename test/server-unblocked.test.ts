// What `moga serve` does while a project opens never holds its one thread (#2021): an engine's answer received with
// one copy however it is cut, PNGs read and written on a worker thread, ffprobe and ffmpeg run beside it and each file
// read once. `beside` counts the turns the event loop took before an answer came: work done on this thread takes none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import child, { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { PNG } from 'pngjs';
import { createContext } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { enginePreview } from '../ops/engine-preview.ts';
import { ffmpeg, runFfmpegBytes } from '../ops/ffmpeg.ts';
import { probeMedia, readAhead, stillOf } from '../ops/media-read.ts';
import { partReader } from '../ops/parts.ts';
import { placeholders } from '../ops/placeholder.ts';
import { placeholdersLater, withPlaceholders } from '../ops/media-ids.ts';
import { pngWidth, readPng, shrink, writePng } from '../ops/png-work.ts';
import { readReferences, referenceFrame } from '../ops/references.ts';
import { registry } from '../ops/registry.ts';
import { decodeWebp } from '../ops/webp.ts';
import { losslessWebp } from '../ops/webp-work.ts';
import { REPO, tmpProject } from './helpers.ts';

async function beside<T>(work: Promise<T>): Promise<{ answer: T; turns: number }> {
  let turns = 0;
  let on = true;
  const turn = () => {
    turns++;
    if (on) setImmediate(turn);
  };
  setImmediate(turn);
  try {
    const answer = await work;
    return { answer, turns };
  } finally {
    on = false;
  }
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'unblocked-'));
/** A test clip, 2 s at 25 fps. */
function clip(dir: string, name: string): string {
  const f = path.join(dir, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25:d=2', '-pix_fmt', 'yuv420p', f]);
  return f;
}
/** Premultiplied RGBA with clear, half clear and solid pixels. */
function pixels(w: number, h: number): Buffer {
  const b = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = [0, 128, 255][i % 3]!;
    b.set([((i * 7) % 256) * (a / 255), ((i * 13) % 256) * (a / 255), ((i * 29) % 256) * (a / 255), a], i * 4);
  }
  return b;
}

test('parts come whole and in order, wherever the chunks are cut', () => {
  const parts = [Buffer.from('{"a":1}'), Buffer.alloc(0), Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251)), Buffer.from('z')];
  const sent = Buffer.concat(
    parts.flatMap((p) => {
      const n = Buffer.alloc(4);
      n.writeUInt32LE(p.length);
      return [n, p];
    }),
  );
  for (const size of [1, 2, 3, 5, 64, 1003, sent.length]) {
    const got: Buffer[] = [];
    const take = partReader((p) => got.push(p));
    for (let i = 0; i < sent.length; i += size) take(sent.subarray(i, i + size));
    assert.deepEqual(got, parts, `chunks of ${size}`);
    // a part is the only one in its memory, so it can move to another thread
    assert.ok(got.every((p) => p.buffer.byteLength === p.length));
  }
});

test('a PNG is written and read beside the server, with the pixels this thread would give', async () => {
  const [w, h] = [1280, 720];
  const raw = pixels(w, h);
  const before = Buffer.from(raw);
  const wrote = await beside(writePng(raw, w, h));
  assert.ok(wrote.turns > 0, 'written on this thread');
  assert.deepEqual(raw, before);
  assert.equal(pngWidth(wrote.answer), w);
  const want = PNG.sync.read(Buffer.from(wrote.answer));
  // straight alpha again: a solid pixel as it was, a half clear one divided by its alpha
  assert.deepEqual([...want.data.subarray(8, 12)], [...raw.subarray(8, 12)]);
  assert.equal(want.data[4], Math.min(255, Math.round((raw[4]! * 255) / 128)));
  const whole = await beside(readPng(wrote.answer));
  assert.ok(whole.turns > 0, 'read on this thread');
  assert.ok(Buffer.from(whole.answer.data).equals(want.data));
  const small = await readPng(wrote.answer, 320);
  assert.deepEqual([small.width, small.height], [320, 180]);
  assert.ok(Buffer.from(small.data).equals(Buffer.from(shrink(want, 320).data)));
  // a placeholder's still does not wait behind a whole cover
  const done: string[] = [];
  const icon = PNG.sync.write(new PNG({ width: 100, height: 56 }));
  await Promise.all([readPng(wrote.answer).then(() => done.push('cover')), readPng(icon).then(() => done.push('still'))]);
  assert.deepEqual(done, ['still', 'cover']);
  // a file that is no PNG fails alone; the worker goes on
  await assert.rejects(readPng(Buffer.from('not a picture')));
  assert.equal((await readPng(wrote.answer, 64)).width, 64);
});

test("a note's frame is encoded beside the server, every pixel kept, one after another", async () => {
  const [w, h] = [1280, 720];
  const raw = new Uint8Array(pixels(w, h));
  const before = raw.slice();
  const one = await beside(losslessWebp(raw, w, h));
  assert.ok(one.turns > 100, `encoded on this thread (${one.turns} turns)`);
  assert.deepEqual(raw, before, 'the pixels stay the asker’s');
  const back = await decodeWebp(one.answer);
  assert.deepEqual([back.width, back.height], [w, h]);
  assert.ok(Buffer.from(back.data).equals(Buffer.from(raw)), 'a pixel changed');
  // one that fails is told so and holds up none after it
  const done: string[] = [];
  await Promise.all([
    losslessWebp(raw, w, h).then(() => done.push('frame')),
    assert.rejects(losslessWebp(new Uint8Array(4), 20_000, 1)).then(() => done.push('bad')),
    losslessWebp(new Uint8Array(16), 2, 2).then(() => done.push('small')),
  ]);
  assert.deepEqual(done, ['frame', 'bad', 'small']);
});

test('the worker runs from the bundled CLI, whose names a bundler changes', async () => {
  fs.mkdirSync(path.join(REPO, 'out'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(REPO, 'out', 'bundle-'));
  try {
    const entry = path.join(dir, 'entry.ts');
    fs.writeFileSync(
      entry,
      `import { readPng, writePng } from '../../ops/png-work.ts';
       const write = 1, read = 2, shrink = 3, worker = 4; (globalThis as any).used = [write, read, shrink, worker];
       let turns = 0; const t = () => { turns++; setImmediate(t).unref(); }; setImmediate(t);
       const p = await writePng(new Uint8Array(640 * 360 * 4).fill(255), 640, 360);
       const wrote = turns; const r = await readPng(p, 320);
       console.log(JSON.stringify([wrote > 0, turns > wrote, r.width, r.data[0]]));`,
    );
    const out = path.join(dir, 'b.mjs');
    await build({
      entryPoints: [entry],
      outfile: out,
      bundle: true,
      platform: 'node',
      format: 'esm',
      minifySyntax: true,
      minifyWhitespace: true,
      banner: { js: "import { createRequire as __r } from 'node:module'; const require = __r(import.meta.url);" },
    });
    assert.deepEqual(JSON.parse(execFileSync(process.execPath, [out], { encoding: 'utf8', timeout: 20_000 })), [true, true, 320, 255]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a file is read once, beside the server, and probeMedia then answers without running a program', async () => {
  const f = clip(tmp(), 'a.mp4');
  const ahead = await beside(Promise.all([readAhead([f]), readAhead([f])]));
  assert.ok(ahead.turns > 0);
  const PATH = process.env.PATH;
  process.env.PATH = '';
  try {
    assert.deepEqual([probeMedia(f).duration, probeMedia(f).video?.fps], [2, 25]);
    // a file that changed is read again
    fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
    assert.throws(() => probeMedia(f), /ffprobe/);
  } finally {
    process.env.PATH = PATH;
  }
  assert.equal(probeMedia(f).duration, 2);
  const bad = path.join(path.dirname(f), 'bad.mp4');
  fs.writeFileSync(bad, 'no video');
  await readAhead([bad, path.join(path.dirname(f), 'missing.mp4')]);
  assert.throws(() => probeMedia(bad), /bad\.mp4: ffprobe cannot read it/);
});

test('a still is drawn beside the server, from a file or from bytes', async () => {
  const f = clip(tmp(), 'a.mp4');
  const still = await beside(stillOf({ file: f }, { at: 1, width: 160, format: 'png' }));
  assert.ok(still.turns > 0);
  assert.equal(pngWidth(still.answer), 160);
  const again = await stillOf({ bytes: still.answer }, { width: 80, format: 'png' });
  assert.equal(pngWidth(again), 80);
  // more than a pipe holds, to a run that stops reading it early
  await runFfmpegBytes(
    'ffmpeg',
    ['-v', 'error', '-f', 'rawvideo', '-s', '16x16', '-pix_fmt', 'rgba', '-i', 'pipe:0', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'],
    {
      input: new Uint8Array(8 << 20),
    },
  );
  await assert.rejects(stillOf({ bytes: Buffer.from('nothing') }, { format: 'png' }), /ffmpeg/);
});

test('a project read by several listings at once keeps what each of them worked out', async () => {
  const dir = tmp();
  const files = ['media/a.mp4', 'media/deep/b.mp4'].map((n) => clip(dir, n));
  const listed = await readReferences(dir, [path.join(dir, 'gone.mp4')]);
  assert.deepEqual(
    listed.map((r) => [r.path, r.duration, r.fps]),
    [
      ['media/a.mp4', 2, 25],
      ['media/deep/b.mp4', 2, 25],
    ],
  );
  const out = path.join(dir, 'out');
  const [x, y] = [placeholders(out), placeholders(out)];
  const [p, same, q] = await Promise.all([x.get(files[0]!, 0.8), y.get(files[0]!, 0.8), y.get(files[1]!, 1.6)]);
  assert.ok(p && q);
  assert.equal(same, p);
  y.save();
  x.save();
  const later = placeholders(out);
  assert.deepEqual([later.peek(files[0]!), later.peek(files[1]!)], [p, q]);
  // the project moved: its files are the ones worked out already
  const moved = path.join(tmp(), 'moved');
  fs.renameSync(dir, moved);
  assert.equal(placeholders(path.join(moved, 'out')).known(path.join(moved, 'media/a.mp4'))?.placeholder, p);
});

test('a listing for the Studio does not wait for placeholders, and says once when they are in', async () => {
  const dir = tmp();
  const out = path.join(dir, 'out');
  clip(dir, 'media/a.mp4');
  fs.writeFileSync(path.join(dir, 'media/broken.mp4'), 'no video');
  const rows = () => [
    { kind: 'reference', name: 'media/a.mp4', duration: 2 },
    { kind: 'reference', name: 'media/broken.mp4', duration: 2 },
  ];
  const told: string[] = [];
  let heard = () => {};
  const once = new Promise<void>((done) => (heard = done));
  placeholdersLater.tell = (d) => (told.push(d), heard());
  try {
    const first = await Promise.all([withPlaceholders(rows(), dir, out), withPlaceholders(rows(), dir, out)]);
    assert.deepEqual(
      first.flat().map((r) => (r as { placeholder?: string }).placeholder),
      [undefined, undefined, undefined, undefined],
    );
    await once;
    const later = (await withPlaceholders(rows(), dir, out)) as { placeholder?: string }[];
    assert.ok(later[0]!.placeholder);
    // one that cannot be read is remembered, so listing again after being told asks for nothing more
    assert.equal(later[1]!.placeholder, undefined);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(told, [dir]);
  } finally {
    delete placeholdersLater.tell;
  }
  // with nobody listening a listing waits for them
  fs.rmSync(out, { recursive: true });
  assert.ok(((await withPlaceholders(rows(), dir, out)) as { placeholder?: string }[])[0]!.placeholder);
});

// Every kind of operation that runs a program (docs/decisions/shared-serve.md#beside): with a call that waits for one on
// this thread, every agent and the Studio would wait too.
test('no operation waits on this thread for a program it runs', { timeout: 180_000 }, async (t) => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
  const video = clip(dir, 'media/a.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=duration=2', path.join(dir, 'media', 'tone.wav')]);
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Rect id="ground" w={320} h={180} x={160} y={90} fill="#202020" />
    <Audio id="tone" src="media/tone.wav" />
  </Composition>
);
`,
  );
  fs.writeFileSync(
    path.join(dir, 'compositions', 'old.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 100, height: 100, fps: 30, background: '#000000' },
      elements: [{ id: 'dot', type: 'shape', start: 0, end: 1, props: { shape: 'rect', w: 10, h: 10, x: 50, y: 50, fill: '#fff' } }],
    }),
  );
  const code = tmp();
  fs.writeFileSync(path.join(code, 'Button.tsx'), 'export const Button = 1;');
  execFileSync('git', ['init', '-q', code]);
  ffmpeg(); // looked for on the PATH once in a process, on this thread

  const waited: string[] = [];
  let during = '';
  const mocks = (['spawnSync', 'execFileSync', 'execSync'] as const).map((name) => {
    const real = child[name] as (...a: unknown[]) => unknown;
    return t.mock.method(child, name, ((...a: unknown[]) => (waited.push(`${during}: ${String(a[0])} ${String(a[1]).slice(0, 80)}`), real(...a))) as never);
  });
  syncBuiltinESMExports();
  t.after(() => (mocks.forEach((m) => m.mock.restore()), syncBuiltinESMExports()));
  const step = async (name: string, work: () => unknown) => ((during = name), await work());

  await step('find_media', () => run('find_media', { dir: path.join(dir, 'media') }));
  await step('a frame of a reference', () => referenceFrame(dir, 'media/a.mp4', 1, path.join(dir, 'out', 'one.png')));
  await step('link_codebase', () => run('link_codebase', { path: code }));
  await step('browse code', () => run('browse', { kind: ['code'], q: 'button' }));
  await step('the preview of a JSON composition', () => enginePreview(dir, 'old', ctx.project.compiled({ composition: 'old' })));
  if (fs.existsSync(engineBinary())) {
    await step('export_sound', () => run('export_sound', { composition: 'film', format: 'mp3' }));
    await step('render', () => run('render', { composition: 'film', quality: 'draft' }));
  }
  assert.ok(fs.existsSync(video));
  assert.deepEqual(waited, []);
});
