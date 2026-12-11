// A film of everything at once, rendered and then measured: live-looking footage whose sound is a beep on each white
// flash, the same footage again later and quieter, a muted copy, a video with no sound at all, a picture, background
// music, two sound effects, a component and elements in motion. The render's sound must hold each beep within a frame
// of its flash and of where the composition puts it, at its own level over the music, the effects at their times,
// nothing from the muted copy, and the silent video must not stop the mix. Needs Chromium and ffmpeg.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
after(() => ctx.renderer.close());
const dir = ctx.project.dir;
const run = (name: string, input: object) => registry.run(name, input, ctx) as Promise<any>;
const media = path.join(dir, 'media');
fs.mkdirSync(media, { recursive: true });
const ff = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

const FPS = 30;
const RATE = 48000;
/** Seconds into talk.mp4 where it flashes white and beeps (1 kHz, 60 ms). */
const MARKS = [0.5, 1.5, 2.5, 3.5];
const flashAt = MARKS.map((t) => `between(t,${t},${t + 1 / FPS - 1e-3})`).join('+');
const beepAt = MARKS.map((t) => `between(t,${t},${t + 0.06})`).join('+');
// footage: a moving test pattern (standing in for a camera's), white on its marks, with its own sound
ff(
  '-f',
  'lavfi',
  '-i',
  `testsrc2=s=320x180:r=${FPS}:d=4`,
  '-f',
  'lavfi',
  '-i',
  `aevalsrc='0.8*sin(2*PI*1000*t)*(${beepAt})':s=${RATE}:d=4`,
  '-vf',
  `drawbox=c=white:t=fill:enable='${flashAt}'`,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-shortest',
  path.join(media, 'talk.mp4'),
);
ff('-f', 'lavfi', '-i', `testsrc=s=320x180:r=${FPS}:d=3`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(media, 'silent.mp4'));
ff('-f', 'lavfi', '-i', 'testsrc=s=320x180:d=1', '-frames:v', '1', path.join(media, 'photo.png'));
ff('-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*220*t)':s=${RATE}:d=7`, path.join(media, 'bgm.wav'));
ff('-f', 'lavfi', '-i', `aevalsrc='0.8*sin(2*PI*3000*t)':s=${RATE}:d=0.04`, path.join(media, 'click.wav'));

const box = { x: 160, y: 90, w: 320, h: 180 };
const film = {
  version: 2,
  meta: { width: 320, height: 180, fps: FPS, theme: 'light', duration: 6 },
  elements: [
    { id: 'bgm', type: 'audio', props: { src: '/media/bgm.wav', volume: 0.3 } },
    // shot 1: the footage from 0.2 s in, so its marks fall at 0.3, 1.3 and 2.3 s
    {
      id: 'shot1',
      type: 'composition',
      start: 0,
      end: 3,
      elements: [
        { id: 'talk', type: 'video', props: { src: '/media/talk.mp4', in: 0.2, ...box } },
        // a muted copy under it, its marks at 0.6 and 1.6 s: never heard
        { id: 'muted', type: 'video', start: 0.1, end: 2, props: { src: '/media/talk.mp4', muted: true, ...box, w: 80, h: 45, x: 60, y: 40 } },
        { id: 'title', type: 'text', props: { text: '原声', x: 160, y: 150, fontSize: 28, color: '#ffffff' }, motion: [{ use: 'pop', at: 0.2 }] },
      ],
    },
    // a video with no sound of its own, across the cut
    { id: 'nosound', type: 'video', start: 2, end: 4, props: { src: '/media/silent.mp4', ...box, w: 120, h: 68, x: 250, y: 40 } },
    // shot 2: a picture, the footage again at half volume from 0.2 s into its element (marks at 4.2 and 5.2 s), a chip
    {
      id: 'shot2',
      type: 'composition',
      start: 3,
      end: 6,
      elements: [
        { id: 'photo', type: 'image', props: { src: '/media/photo.png', ...box }, anim: [{ prop: 'scale', from: 1, to: 1.1, at: 0, dur: 3, ease: 'linear' }] },
        { id: 'talk2', type: 'video', start: 0.5, props: { src: '/media/talk.mp4', start: 0.2, volume: 0.5, ...box, w: 160, h: 90 } },
        { id: 'chip', type: 'component', props: { tag: 'm3e-chip', x: 160, y: 160, attrs: { label: 'SFX' } }, motion: [{ use: 'pop', at: 0.1 }] },
      ],
    },
    { id: 'click1', type: 'audio', start: 4.6, props: { src: '/media/click.wav' } },
    { id: 'click2', type: 'audio', start: 5.4, props: { src: '/media/click.wav' } },
  ],
};
fs.writeFileSync(path.join(dir, 'compositions', 'mixed.json'), JSON.stringify(film));

/** The render's sound, one channel at RATE. */
function samples(file: string): Float32Array {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
}
/** How strong `hz` is in 10 ms windows (Goertzel, as an amplitude), one value a window. */
function band(x: Float32Array, hz: number, win = RATE / 100): number[] {
  const out: number[] = [];
  const k = 2 * Math.cos((2 * Math.PI * hz) / RATE);
  for (let a = 0; a + win <= x.length; a += win) {
    let s1 = 0,
      s2 = 0;
    for (let i = a; i < a + win; i++) {
      const s = x[i]! + k * s1 - s2;
      s2 = s1;
      s1 = s;
    }
    out.push((2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2))) / win);
  }
  return out;
}
/** Where a band rises past `over` (seconds), and its peak level in each rise. */
function onsets(levels: number[], over: number): { t: number; peak: number }[] {
  const out: { t: number; peak: number }[] = [];
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! > over && !(levels[i - 1]! > over)) out.push({ t: i / 100, peak: 0 });
    if (levels[i]! > over) out.at(-1)!.peak = Math.max(out.at(-1)!.peak, levels[i]!);
  }
  return out;
}
const luma = (file: string, n: number) =>
  execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),scale=1:1,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'])[0]!;

test('a film of footage with sound, music, effects, pictures and components renders each sound where it belongs', async (t) => {
  const lint = await run('lint', { composition: 'mixed', render: false });
  assert.deepEqual(
    lint.issues.filter((i: any) => i.severity === 'error'),
    [],
  );
  // the sound track the Studio plays and the render mixes: the footage's own sound beside the audio elements
  const c = ctx.project.compiled({ composition: 'mixed' });
  assert.deepEqual(
    c.meta.sounds!.map((s) => [s.id, +(s.at ?? 0).toFixed(3), s.in ?? 0, !!s.video]),
    [
      ['bgm', 0, 0, false],
      ['talk', 0, 0.2, true],
      ['nosound', 2, 0, true],
      ['talk2', 3.7, 0, true],
      ['click1', 4.6, 0, false],
      ['click2', 5.4, 0, false],
    ],
  );
  await run('render', { composition: 'mixed' });
  const out = path.join(dir, 'out', 'mixed.mp4');
  const x = samples(out);
  assert.ok(Math.abs(x.length / RATE - 6) < 0.1, `the sound lasts the film: ${x.length / RATE} s`);

  // the footage's beeps: at 0.3, 1.3, 2.3 (shot 1) and 4.2, 5.2 (shot 2), each within a frame; none from the muted copy
  const beeps = onsets(band(x, 1000), 0.05);
  const want = [0.3, 1.3, 2.3, 4.2, 5.2];
  t.diagnostic(`beeps at ${beeps.map((b) => `${b.t} s (${b.peak.toFixed(3)})`).join(', ')}`);
  assert.equal(beeps.length, want.length, `beeps at ${beeps.map((b) => b.t).join(', ')}`);
  beeps.forEach((b, i) => assert.ok(Math.abs(b.t - want[i]!) <= 1 / FPS, `beep ${i} at ${b.t} s, wanted ${want[i]} s`));
  // shot 2 plays it at half the level
  const loud = (beeps[0]!.peak + beeps[1]!.peak + beeps[2]!.peak) / 3;
  const quiet = (beeps[3]!.peak + beeps[4]!.peak) / 2;
  assert.ok(Math.abs(quiet / loud - 0.5) < 0.1, `half volume: ${(quiet / loud).toFixed(2)}`);

  // the beep at 1.3 s is heard on the frame that flashes white, and the frames around it do not
  const n = Math.round(1.3 * FPS);
  assert.ok(luma(out, n) > 200, `frame ${n} flashes with its beep (${luma(out, n)})`);
  assert.ok(luma(out, n - 1) < 180 && luma(out, n + 1) < 180, `only frame ${n} flashes (${luma(out, n - 1)}, ${luma(out, n + 1)})`);

  // the effects at 4.6 and 5.4 s
  const clicks = onsets(band(x, 3000), 0.05);
  t.diagnostic(`clicks at ${clicks.map((k) => `${k.t} s`).join(', ')}`);
  assert.deepEqual(
    clicks.map((k) => Math.abs(k.t - (k.t < 5 ? 4.6 : 5.4)) <= 1 / FPS),
    [true, true],
    `clicks at ${clicks.map((k) => k.t).join(', ')}`,
  );

  // the music under everything, at its level (0.5 × 0.3), not pushed down by what plays over it
  const bgm = band(x, 220);
  const level = (from: number, to: number) => bgm.slice(from * 100, to * 100).reduce((a, b) => a + b, 0) / ((to - from) * 100);
  for (const [a, b] of [
    [0.5, 1.2],
    [3.0, 4.0],
    [5.5, 5.9],
  ])
    assert.ok(Math.abs(level(a!, b!) - 0.15) < 0.02, `music at ${a}–${b} s: ${level(a!, b!).toFixed(3)}`);
  t.diagnostic(`music ${[0.5, 3, 5.5].map((a) => level(a, a + 0.4).toFixed(3)).join(', ')}`);
});

test('the preview plays the same sounds on one clock: the footage, the music and the effects, nothing from the muted copy or the silent video', async (t) => {
  const { createStageHandler, listen } = await import('../ops/stage-server.ts');
  const { chromium } = await import('playwright');
  const server = await listen(createStageHandler(ctx.project), 0);
  // sound plays without a click first, as in the Studio (the press of Play is the app's, not the page's)
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    // everything the stage sends to the speakers is also recorded, with the context time of each block
    await page.addInitScript(() => {
      const w = window as any;
      w.heardBlocks = [] as { at: number; x: number[] }[];
      const taps = new WeakMap<BaseAudioContext, AudioNode>();
      const connect = AudioNode.prototype.connect as (...a: unknown[]) => unknown;
      AudioNode.prototype.connect = function (this: AudioNode, to: unknown, ...rest: unknown[]) {
        const ctx = this.context as AudioContext;
        if (to === ctx.destination && !taps.has(ctx)) {
          const rec = ctx.createScriptProcessor(4096, 2, 1);
          rec.onaudioprocess = (e) => {
            const l = e.inputBuffer.getChannelData(0);
            w.heardBlocks.push({ at: e.playbackTime, x: Array.from(l) });
          };
          const mute = ctx.createGain();
          mute.gain.value = 0;
          connect.call(rec, mute);
          connect.call(mute, ctx.destination);
          taps.set(ctx, rec);
        }
        if (to === ctx.destination) connect.call(this, taps.get(ctx));
        return connect.call(this, to, ...rest);
      } as typeof AudioNode.prototype.connect;
    });
    await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          (window as any).nsh = { postMessage: (m: string) => JSON.parse(m).type === 'loaded' && done() };
          postMessage(JSON.stringify({ type: 'load', composition: 'mixed' }), '*');
        }),
    );
    // played from 1 s to its end
    await page.evaluate(() => new Promise<void>((done) => window.MOGA.play(1, (t) => t === null && done())));
    const blocks = (await page.evaluate(() => (window as any).heardBlocks)) as { at: number; x: number[] }[];
    const start = blocks[0]!.at;
    const x = new Float32Array(Math.round((blocks.at(-1)!.at - start) * RATE) + 4096);
    for (const b of blocks) x.set(b.x, Math.round((b.at - start) * RATE));
    // a real-time recording has no fixed start, so the sounds are timed against each other: from the first beep
    assert.ok(
      band(x, 220).some((v) => v > 0.1),
      'the music is heard',
    );
    // a real-time recording can drop a block inside a beep: rises closer than 0.1 s are one sound
    const one = (ts: number[]) => ts.filter((v, i) => i === 0 || v - ts[i - 1]! > 0.1);
    const rises = one(onsets(band(x, 1000), 0.03).map((b) => b.t));
    const t0 = rises[0] ?? 0;
    const beeps = rises.map((v) => +(v - t0).toFixed(2));
    const clicks = one(onsets(band(x, 3000), 0.03).map((k) => k.t)).map((v) => +(v - t0).toFixed(2));
    t.diagnostic(`from the first beep: beeps at ${beeps.join(', ')} s; clicks at ${clicks.join(', ')} s`);
    // from 1 s: shot 1's marks at 1.3 and 2.3 s, shot 2's at 4.2 and 5.2 s; the effects at 4.6 and 5.4 s (all from 1.3 s)
    const want = [0, 1, 2.9, 3.9];
    // (levels are measured on the render: a real-time recording drops blocks)
    assert.equal(beeps.length, want.length, `beeps at ${beeps.join(', ')}`);
    beeps.forEach((b, i) => assert.ok(Math.abs(b - want[i]!) <= 1 / FPS, `beep ${i} at ${b} s, wanted ${want[i]} s`));
    assert.deepEqual(
      clicks.map((k, i) => Math.abs(k - [3.3, 4.1][i]!) <= 1 / FPS),
      [true, true],
      `clicks at ${clicks.join(', ')}`,
    );
  } finally {
    await browser.close();
    server.close();
  }
});
