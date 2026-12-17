// Packing media for the Marketplace (pack_media, set_media_info, hub_publish { media }): each file measured with
// ffmpeg (type, duration, size, frame rate, a sound's waveform), what a person said about it added, and its previews
// (a cover, a video's frames, a sound to hear) on the Hub. Needs ffmpeg, so it runs with the render tests.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { decodePeaks } from '../ops/media-meta.ts';
import { colourTable } from '../ops/media-ids.ts';
import { readAny, type MediaManifest } from '../ops/package-format.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());
const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

const ffmpeg = (...args: string[]) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

/** A project with a whoosh, a looping bed, a short clip and a texture, filed in a folder "kit". */
async function kit() {
  const ctx = createContext(tmpProject());
  const m = (f: string) => path.join(ctx.project.dir, 'media', f);
  fs.mkdirSync(m('sfx'), { recursive: true });
  // a whoosh: noise that swells and falls in 0.6 s
  ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=d=0.6:c=pink:a=0.5', '-af', 'afade=t=in:d=0.3,afade=t=out:st=0.3:d=0.3', m('sfx/whoosh.wav'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=220:d=4', '-c:a', 'libmp3lame', '-q:a', '6', m('bed.mp3'));
  ffmpeg('-f', 'lavfi', '-i', 'testsrc=d=2:s=320x180:r=25', '-pix_fmt', 'yuv420p', m('clip.mp4'));
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0xd8c8a8:s=256x128', '-frames:v', '1', m('paper.png'));
  await run(ctx, 'move_to_folder', {
    folder: 'kit',
    items: ['sfx/whoosh.wav', 'bed.mp3', 'clip.mp4', 'paper.png'].map((f) => ({ kind: 'media', name: `media/${f}` })),
  });
  return ctx;
}

test('pack_media measures each file and adds what set_media_info said; a BY licence needs every credit', async () => {
  const ctx = await kit();
  await run(ctx, 'set_media_info', { media: 'media/sfx/whoosh.wav', use: 'sfx' });
  const info = await run(ctx, 'set_media_info', { media: 'media/bed.mp3', use: 'music', loop: { start: 0, end: 4 }, bpm: 120, key: 'A minor' });
  assert.deepEqual(info.info, { use: 'music', loop: { start: 0, end: 4 }, bpm: 120, key: 'A minor' });
  await assert.rejects(run(ctx, 'set_media_info', { media: 'media/clip.mp4', use: 'music' }), /use is one of footage, loop, overlay/);
  await assert.rejects(run(ctx, 'set_media_info', { media: 'media/bed.mp3', loop: { start: 3, end: 1 } }), /loop/);
  // null takes a field away
  assert.deepEqual((await run(ctx, 'set_media_info', { media: 'media/bed.mp3', key: null })).info, { use: 'music', loop: { start: 0, end: 4 }, bpm: 120 });
  await run(ctx, 'describe', { ref: 'media:media/sfx/whoosh.wav', text: 'Airy whoosh for a slide-in' });
  await run(ctx, 'interpret_media', { media: 'media/clip.mp4', colour: 'slog3-sgamut3cine' });

  const packed = await run(ctx, 'pack_media', { folder: 'kit', version: '1.0.0', name: 'kit-media' });
  const m = readAny(new Uint8Array(fs.readFileSync(packed.file))).manifest as MediaManifest;
  assert.equal(m.kind, 'media');
  assert.equal(m.license, 'CC0-1.0');
  const by = Object.fromEntries(m.items.map((i) => [i.name, i]));
  assert.deepEqual(Object.keys(by).sort(), ['bed.mp3', 'clip.mp4', 'paper.png', 'sfx/whoosh.wav']);
  const w = by['sfx/whoosh.wav'];
  assert.equal(w.description, 'Airy whoosh for a slide-in');
  assert.equal(w.media?.type, 'audio');
  assert.equal(w.media?.use, 'sfx');
  assert.ok(Math.abs(w.media!.duration! - 0.6) < 0.05, String(w.media?.duration));
  // its waveform rises and falls: quiet at the ends, loud in the middle
  const p = decodePeaks(w.media!.peaks!).map(([lo, hi]) => hi - lo);
  assert.equal(p.length, 256);
  assert.ok(p[128] > p[3] * 3 && p[128] > p[252] * 3, `${p[3]} ${p[128]} ${p[252]}`);
  assert.deepEqual(
    { ...by['bed.mp3'].media, duration: undefined, peaks: undefined },
    {
      type: 'audio',
      use: 'music',
      loop: { start: 0, end: 4 },
      bpm: 120,
      duration: undefined,
      peaks: undefined,
    },
  );
  assert.deepEqual(
    { ...by['clip.mp4'].media, duration: Math.round(by['clip.mp4'].media!.duration!) },
    { type: 'video', width: 320, height: 180, fps: 25, duration: 2, colour: 'slog3-sgamut3cine' },
  );
  assert.deepEqual(by['paper.png'].media, { type: 'image', width: 256, height: 128 });

  await assert.rejects(run(ctx, 'pack_media', { folder: 'kit', version: '1.0.0', license: 'CC-BY-4.0' }), /asks for credit/);
  await assert.rejects(run(ctx, 'pack_media', { folder: 'kit', version: '1.0.0', license: 'MIT' }), /enum|CC0/);
  // files named one by one instead of a folder
  const two = await run(ctx, 'pack_media', { files: ['media/bed.mp3', 'sfx/whoosh.wav'], version: '1.0.0', name: 'two', title: 'Two' });
  assert.deepEqual(two.items.map((i: any) => i.name).sort(), ['bed.mp3', 'sfx/whoosh.wav']);
});

test('a clip recorded in Log comes into another project still interpreted', async () => {
  const ctx = await kit();
  await run(ctx, 'interpret_media', { media: 'media/clip.mp4', colour: 'vlog-vgamut' });
  await run(ctx, 'hub_publish', { media: true, folder: 'kit', version: '1.0.0', name: 'log-kit' });
  const into = createContext(tmpProject());
  await run(into, 'hub_import', { name: 'log-kit', items: ['media:clip.mp4'] });
  assert.deepEqual(Object.values(colourTable(into.project.dir)), ['vlog-vgamut']);
});

test('hub_publish { media } sends each item its previews: a cover, a video strip, a sound to hear', async () => {
  const ctx = await kit();
  await run(ctx, 'set_media_info', { media: 'media/sfx/whoosh.wav', use: 'sfx' });
  const r = await run(ctx, 'hub_publish', { media: true, folder: 'kit', version: '1.0.0', name: 'kit-media' });
  assert.equal(r.items, 4);
  assert.equal(r.previews, 4);
  const items = (await run(ctx, 'hub_items', { kind: 'media', query: 'kit-media' })).items;
  const by = Object.fromEntries(items.map((i: any) => [i.name, i]));
  const whoosh = await fetch(by['sfx/whoosh.wav'].audio);
  assert.equal(whoosh.status, 200);
  assert.equal(whoosh.headers.get('content-type'), 'audio/mp4');
  assert.ok(by['bed.mp3'].audio && !by['bed.mp3'].previews);
  const strip = await fetch(by['clip.mp4'].sprite);
  assert.equal(strip.headers.get('content-type'), 'image/jpeg');
  assert.ok(by['clip.mp4'].previews.light && by['paper.png'].previews.dark);
  assert.ok(!by['paper.png'].audio && !by['paper.png'].sprite);

  // a bundle's media say what they are too, and get the same previews
  const b = await run(ctx, 'hub_publish', { folder: 'kit', version: '1.0.0', name: 'kit-bundle', preview: true, item_covers: true });
  assert.ok(b.item_covers >= 4);
  const sfx = (await run(ctx, 'hub_items', { kind: 'media', use: 'sfx', query: 'kit-bundle' })).items;
  assert.deepEqual(
    sfx.map((i: any) => [i.package.kind, i.name, !!i.audio]),
    [['bundle', 'sfx/whoosh.wav', true]],
  );
});

test("a media package carries its files' tags and the ones they share", async () => {
  const ctx = createContext(tmpProject());
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  for (const n of ['dot-a.png', 'dot-b.png']) {
    ffmpeg('-f', 'lavfi', '-i', 'color=c=0x336699:s=16x16', '-frames:v', '1', path.join(ctx.project.dir, 'media', n));
    await run(ctx, 'tag', { items: [{ kind: 'media', name: `media/${n}` }], add: ['Dot', n.slice(0, 5)] });
  }
  const r = await run(ctx, 'pack_media', { files: ['media/dot-a.png', 'media/dot-b.png'], version: '1.0.0', name: 'tagged-dots' });
  assert.deepEqual(r.tags.slice(0, 1), ['dot'], 'what both carry comes first');
  assert.deepEqual(
    r.items.map((i: { tags?: string[] }) => i.tags),
    [
      ['dot', 'dot-a'],
      ['dot', 'dot-b'],
    ],
  );
});
