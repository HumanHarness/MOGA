// A film of everything at once, rendered and then measured: live-looking footage whose sound is a beep on each white
// flash, the same footage again later and quieter, a muted copy, a video with no sound at all, a picture, background
// music, two sound effects and elements in motion. The render's sound must hold each beep within a frame
// of its flash and of where the composition puts it, at its own level over the music, the effects at their times,
// nothing from the muted copy, and the silent video must not stop the mix. Needs the engine and ffmpeg.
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

fs.writeFileSync(
  path.join(dir, 'compositions', 'mixed.tsx'),
  `export default (
  <Composition id="mixed" width={320} height={180} fps={${FPS}} duration={6}>
    <Audio id="bgm" src="media/bgm.wav" volume={0.3} />
    {/* the footage from 0.2 s in, so its marks fall at 0.3, 1.3 and 2.3 s */}
    <Video id="talk" src="media/talk.mp4" offset={0.2} duration={3} x={160} y={90} w={320} h={180} />
    {/* a muted copy over it, its marks at 0.6 and 1.6 s: never heard */}
    <Video id="muted" src="media/talk.mp4" muted={true} start={0.1} duration={1.9} x={60} y={40} w={80} h={45} />
    <Text id="title" text="原声" size={28} color="#ffffff" align="center" x={160} y={150} duration={3} scale={[{at: 0.2, value: 0}, {at: 0.8, value: 1}]} />
    {/* a video with no sound of its own, across the cut */}
    <Video id="nosound" src="media/silent.mp4" start={2} duration={2} x={250} y={40} w={120} h={68} />
    {/* a picture, and the footage again at half volume from 0.2 s into its element (marks at 4.2 and 5.2 s) */}
    <Image id="photo" src="media/photo.png" start={3} duration={3} x={160} y={90} w={320} h={180} />
    <Video id="talk2" src="media/talk.mp4" start={3.5} duration={2.5} time={(t) => max(0, t - 0.2)} volume={0.5} x={160} y={90} w={160} h={90} />
    <Audio id="click1" src="media/click.wav" start={4.6} />
    <Audio id="click2" src="media/click.wav" start={5.4} />
  </Composition>
);
`,
);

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

test('a film of footage with sound, music, effects and pictures renders each sound where it belongs', async (t) => {
  const lint = await run('lint', { composition: 'mixed' });
  assert.deepEqual(
    lint.issues.filter((i: any) => i.severity === 'error'),
    [],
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
