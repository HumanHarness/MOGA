// Whether a video looks like camera Log footage its file does not name (core/log-hint.ts, colour_hint): only a hint,
// read from its code values, with the camera maker's curves offered first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { colourAt } from '../ops/media-ids.ts';
import { codesOf } from '../ops/media-read.ts';
import { countPlanes, emptyCounts, looksLog, measure } from '../core/log-hint.ts';
import { INTERPRETATIONS } from '../core/colour-interpretations.ts';
import { tmpProject } from './helpers.ts';

const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

// Smooth moving gradients with sensor-like noise, as 10-bit HEVC: footage with no flat areas. Its colours and seeds are
// fixed: gradients otherwise picks both colours at random on every run (its seed moves only the line), and a run that
// drew near-black ones failed the bright clip on its blacks.
const SCENE = 'gradients=s=320x180:d=2:speed=0.05:c0=0x35577f:c1=0xc8925a:seed=1,noise=alls=8:allf=t:all_seed=1,format=yuv420p10le';
const CLIPS = {
  // blacks lifted to code 100 and up, chroma pulled to a third: what a Log curve on a wide gamut records
  log: `${SCENE},lutyuv=y='val*0.45+100':u='(val-512)*0.3+512':v='(val-512)*0.3+512'`,
  // the same flat colours but blacks at video black (code 64)
  crushed: `${SCENE},lutyuv=y='max(64,(val-450)*1.5+64)':u='(val-512)*0.3+512':v='(val-512)*0.3+512'`,
  // lifted blacks and flat colours, as a daylight scene with no deep shadows has, but highlights at SDR white
  bright: `${SCENE},lutyuv=y='min(1000,(val-244)*1.7+130)':u='(val-512)*0.3+512':v='(val-512)*0.3+512'`,
  // lifted blacks, as a faded grade has, but colours at full strength
  faded: `${SCENE},lutyuv=y='val*0.45+100'`,
  // a screen recording: one grey with a box on it
  flat: 'color=c=0x404040:s=320x180:d=2,drawbox=x=40:y=40:w=80:h=30:c=0x808080:t=fill,format=yuv420p10le',
};

function clip(dir: string, name: string, filter: string, ...extra: string[]): string {
  const file = path.join(dir, name);
  // prettier-ignore
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', filter, '-c:v', 'libx265', '-x265-params', 'log-level=0', ...extra, file]);
  assert.equal(r.status, 0, r.stderr?.toString());
  return file;
}

test('only lifted blacks, highlights under white, flat colours and no flat graphics together look like Log', async () => {
  const dir = fs.mkdtempSync(path.join(tmpProject(), 'clips-'));
  const seen: Record<string, { looksLog: boolean; why: string }> = {};
  for (const [name, filter] of Object.entries(CLIPS)) seen[name] = looksLog(measure(await codesOf(clip(dir, `${name}.mp4`, filter))));
  assert.equal(seen.log!.looksLog, true, seen.log!.why);
  assert.match(seen.crushed!.why, /blacks reach code/);
  assert.match(seen.bright!.why, /highlights reach code/);
  assert.match(seen.faded!.why, /too saturated/);
  assert.match(seen.flat!.why, /one flat tone/);
  for (const name of ['crushed', 'bright', 'faded', 'flat']) assert.equal(seen[name]!.looksLog, false, name);
});

test('a few unreadable samples say nothing', () => {
  assert.deepEqual(looksLog({ black: 0.2, white: 0.6, chroma: 0.02, flat: 0.01, samples: 10 }), { looksLog: false, why: 'too few frames could be read' });
});

test('the browser’s planes count as the desktop’s ffmpeg reads them', async () => {
  const dir = fs.mkdtempSync(path.join(tmpProject(), 'clips-'));
  const file = clip(dir, 'log.mp4', CLIPS.log);
  const desktop = measure(await codesOf(file));
  // the planes web/src/media-read.ts hands countPlanes (runtime/engine-media.ts ycbcr): Y′, then Cb and Cr
  // interleaved, 16 bits with the code in the top bits, for the same five frames
  const counts = emptyCounts();
  for (let k = 0; k < 5; k++) {
    // prettier-ignore
    const r = spawnSync('ffmpeg', ['-v', 'error', '-skip_frame', 'nokey', '-noaccurate_seek', '-ss', String((2 * (k + 0.5)) / 5), '-i', file, '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', 'pipe:1']);
    const raw = new Uint16Array(r.stdout.slice().buffer);
    const [w, h] = [320, 180];
    const out = new Uint16Array(w * h * 1.5);
    for (let i = 0; i < w * h; i++) out[i] = raw[i]! << 6;
    const q = (w * h) / 4;
    for (let i = 0; i < q; i++) {
      out[w * h + 2 * i] = raw[w * h + i]! << 6;
      out[w * h + 2 * i + 1] = raw[w * h + q + i]! << 6;
    }
    countPlanes(counts, { bytes: new Uint8Array(out.buffer), w, h, sixteen: true, sampling: '420' });
  }
  const web = measure(counts);
  assert.ok(Math.abs(web.black - desktop.black) < 0.01, `black ${web.black} against ${desktop.black}`);
  assert.ok(Math.abs(web.chroma - desktop.chroma) < 0.01, `chroma ${web.chroma} against ${desktop.chroma}`);
  assert.equal(looksLog(web).looksLog, true);
});

test('colour_hint only hints, and offers the camera maker’s curves first', async () => {
  const ctx = createContext(tmpProject());
  const dir = ctx.project.dir;
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  clip(path.join(dir, 'media'), 'gh6.mov', CLIPS.log, '-metadata', 'make=Panasonic');
  clip(path.join(dir, 'media'), 'phone.mov', CLIPS.faded, '-movflags', 'use_metadata_tags', '-metadata', 'com.apple.quicktime.make=Apple');
  fs.writeFileSync(path.join(dir, 'media', 'voice.wav'), 'not really a sound');

  const gh6 = await run(ctx, 'colour_hint', { media: 'media/gh6.mov' });
  assert.equal(gh6.looksLog, true);
  assert.equal(gh6.maker, 'Panasonic');
  assert.equal(gh6.candidates[0], 'vlog-vgamut');
  assert.deepEqual([...gh6.candidates].sort(), INTERPRETATIONS.map((i) => i.id).sort());
  assert.match(gh6.media, /^media:/);
  // a hint sets nothing
  assert.equal(colourAt(dir, 'media/gh6.mov'), undefined);

  const phone = await run(ctx, 'colour_hint', { media: 'media/phone.mov' });
  assert.equal(phone.looksLog, false);
  assert.equal(phone.maker, 'Apple');
  assert.deepEqual(
    phone.candidates.slice(0, 2),
    INTERPRETATIONS.filter((i) => i.maker === 'Apple').map((i) => i.id),
  );

  // its interpretation now, once a person chose one
  await run(ctx, 'interpret_media', { media: gh6.media, colour: 'vlog-vgamut' });
  assert.equal((await run(ctx, 'colour_hint', { media: gh6.media })).colour, 'vlog-vgamut');

  await assert.rejects(run(ctx, 'colour_hint', { media: 'media/voice.wav' }), /not a video/);
  await assert.rejects(run(ctx, 'colour_hint', { media: 'media/missing.mov' }), /not a file of this project/);
});
