// Playing on the stage: video layers decode their clips in the page (WebCodecs) and must show, frame by frame, the
// very frame a render shows (the still for that frame). Each frame of the clip carries its number in two greys (left
// and right half; grey reads back the same whatever colour matrix a decoder assumes), so a picture names its frame. Needs Chromium and ffmpeg, so it runs in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { footageFrame } from '../ops/references.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const dir = ctx.project.dir;
const FPS = 30;
// a 24 fps clip with B-frames, so decode order, presentation order and the composition's frames all differ
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  `nullsrc=size=320x180:rate=24:duration=3,format=yuv444p,geq=lum='if(lt(X,W/2),16+mod(N,14)*16,16+floor(N/14)*16)':cb=128:cr=128`,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-bf',
  '3',
  '-g',
  '12',
  path.join(dir, 'media', 'coded.mp4'),
]);
fs.writeFileSync(
  path.join(dir, 'compositions', 'coded.json'),
  JSON.stringify({
    version: 1,
    meta: { width: 320, height: 180, fps: FPS, theme: 'dark' },
    scenes: [
      {
        id: 'one',
        start: 0,
        end: 2,
        layers: [{ id: 'clip', type: 'video', props: { src: '/media/coded.mp4', in: 0.4, start: 0.1, x: 160, y: 90, w: 320, h: 180 } }],
      },
    ],
  }),
);
const code = (left: number, right: number) => Math.round((left - 16) / 16) + 14 * Math.round((right - 16) / 16);
// the code of a frame's still, two pixels wide (the left half's grey and the right half's); asked once per frame, since
// the 2d and webgl runs and the scrub test check the same frames and each ffmpeg call costs about 50 ms
const stills = new Map<number, number>();
const stillCode = (n: number) => {
  let c = stills.get(n);
  if (c === undefined) {
    const px = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      footageFrame(dir, 'media/coded.mp4', FPS, n),
      '-vf',
      'scale=2:1:flags=area,format=gray',
      '-f',
      'rawvideo',
      '-',
    ]);
    stills.set(n, (c = code(px[0], px[1])));
  }
  return c;
};
const server = await listen(createStageHandler(ctx.project), 0);
// sound plays without a click first, as in the Studio (the press of Play is the app's, not the page's)
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
after(async () => {
  await browser.close();
  server.close();
});

for (const draw of ['2d', 'webgl'])
  test(`playing shows, at every frame, the frame its still shows (frames drawn by ${draw})`, async () => {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any&draw=${draw}`);
    await page.evaluate(() => postMessage(JSON.stringify({ type: 'load', composition: 'coded' }), '*'));
    await page.waitForFunction(() => typeof window.TOTAL === 'number');
    const seen = await page.evaluate(async () => {
      const out: { n: number; target: number; painted: boolean; left: number; right: number }[] = [];
      document.addEventListener('moga:frame', (e) => {
        const d = (e as CustomEvent).detail as { n: number; target: number; painted: boolean };
        const cv = (e.target as HTMLElement).querySelector('canvas')!;
        // read through a 2D copy, whatever context the layer's canvas has
        const copy = document.createElement('canvas');
        [copy.width, copy.height] = [cv.width, cv.height];
        copy.getContext('2d')!.drawImage(cv, 0, 0);
        const at = (x: number) => copy.getContext('2d')!.getImageData(x, cv.height >> 1, 1, 1).data[0];
        out.push({ n: d.n, target: d.target, painted: d.painted, left: at(cv.width >> 2), right: at((3 * cv.width) >> 2) });
      });
      await new Promise<void>((done) => window.MOGA.play(0, (t) => t === null && done()));
      return out;
    });
    const painted = seen.filter((s) => s.painted);
    assert.ok(painted.length > 40, `${painted.length} frames painted while playing`);
    // the picture is always the frame of the still it says it is, and almost always the one the clock wanted (a
    // late one stays up a moment instead)
    assert.ok(seen.filter((s) => s.n === s.target).length >= 0.9 * seen.length, 'on time');
    for (const s of painted) {
      assert.equal(code(s.left, s.right), stillCode(s.n), `clip frame ${s.n}`);
    }
    // paused, the layer is back on its still
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-layer=clip] img')!).display !== 'none');
    await page.close();
  });

test('jumping and dragging the playhead shows decoded frames, each the frame its still shows, and settles on the asked one', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any`);
  // loaded, with its first frame painted (a jump before that would be painted over by it)
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        // the page's answers, as the Studio's web view hears them
        (window as any).nsh = { postMessage: (m: string) => JSON.parse(m).type === 'loaded' && done() };
        postMessage(JSON.stringify({ type: 'load', composition: 'coded' }), '*');
      }),
  );
  // the preview's first frame is decoded in the page too, not a still
  assert.ok(
    await page.evaluate(() => {
      const cv = document.querySelector<HTMLCanvasElement>('[data-layer=clip] canvas.footage');
      return !!cv && cv.style.display !== 'none';
    }),
    'first frame decoded',
  );
  // jumps back and forth across key frames, then a drag: one move a frame, as fast as the page paints
  const asked = [40, 7, 52, 13, 14, 30, 3];
  const seen = await page.evaluate(
    async ({ asked, fps }) => {
      const out: { n: number; target: number; left: number; right: number }[] = [];
      document.addEventListener('moga:frame', (e) => {
        const d = (e as CustomEvent).detail as { n: number; target: number; painted: boolean };
        if (!d.painted) return;
        const cv = (e.target as HTMLElement).querySelector('canvas')!;
        // read through a 2D copy, whatever context the layer's canvas has
        const copy = document.createElement('canvas');
        [copy.width, copy.height] = [cv.width, cv.height];
        copy.getContext('2d')!.drawImage(cv, 0, 0);
        const at = (x: number) => copy.getContext('2d')!.getImageData(x, cv.height >> 1, 1, 1).data[0];
        out.push({ n: d.n, target: d.target, left: at(cv.width >> 2), right: at((3 * cv.width) >> 2) });
      });
      const settle = async (n: number) => {
        const a = performance.now();
        while (out.at(-1)?.n !== n && performance.now() - a < 10000) await new Promise((r) => setTimeout(r, 5));
      };
      // the layer starts at 0.1 s, 0.4 s into its clip: the clip's still for frame n is n + 9
      const ends: number[] = [];
      for (const n of asked) {
        window.MOGA.scrub(n / fps);
        await settle(n + 9);
        ends.push(out.at(-1)?.n ?? -1);
      }
      for (let n = 20; n < 50; n++) {
        window.MOGA.scrub(n / fps);
        await new Promise((r) => requestAnimationFrame(r));
      }
      await settle(58);
      ends.push(out.at(-1)?.n ?? -1);
      return { out, ends };
    },
    { asked, fps: FPS },
  );
  assert.deepEqual(seen.ends, [...asked.map((n) => n + 9), 58], 'each jump and the drag settle on the frame asked for');
  assert.ok(seen.out.length > asked.length + 10, `${seen.out.length} pictures`);
  // every picture shown on the way is a frame's own, as its still shows it
  for (const s of seen.out) {
    assert.equal(code(s.left, s.right), stillCode(s.n), `clip frame ${s.n}`);
  }
  await page.close();
});

test('playing with sound: the mix starts where a render of that stretch would, and keeps the frames exact', async () => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', path.join(dir, 'media', 'tone.wav')]);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'compositions', 'coded.json'), 'utf8'));
  doc.meta.sounds = [
    { src: '/media/tone.wav', at: 0.5, in: 1, volume: 0.5, fadeIn: 0.2 },
    { src: '/media/tone.wav', at: 0, dur: 0.6 },
  ];
  fs.writeFileSync(path.join(dir, 'compositions', 'coded-sound.json'), JSON.stringify(doc));
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  // every sound the page starts: when (on the sound card's clock), from where in the file, for how long
  await page.addInitScript(() => {
    const started: number[][] = ((window as any).__started = []);
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, duration?: number) {
      started.push([when - this.context.currentTime, offset, duration ?? -1, when]);
      return start.call(this, when, offset, duration);
    };
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any`);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'load', composition: 'coded-sound' }), '*'));
  await page.waitForFunction(() => typeof window.TOTAL === 'number');
  // from 0.3 s: the first sound starts 0.2 s later, 1 s into its file; the second is 0.3 s in, with 0.3 s left
  const r = await page.evaluate(async () => {
    const seen: number[] = [];
    await new Promise<void>((done) => window.MOGA.play(0.3, (t) => (t === null ? done() : seen.push(t))));
    return { seen, started: (window as any).__started as number[][] };
  });
  // read a 2 s window at a time from the stage server (ops/sound-conform.ts), never decoded whole: the first sound is
  // its window 0 from 1 s in, then window 1 on the very sample after; the second one window
  assert.equal(r.started.length, 3, JSON.stringify(r.started));
  const near = (x: number, y: number) => Math.abs(x - y) < 1e-6;
  const a = r.started.find((s) => near(s[1], 1))!;
  const b = r.started.find((s) => near(s[1], 0.3))!;
  const rest = r.started.find((s) => near(s[1], 0))!;
  assert.ok(a && b && rest, JSON.stringify(r.started));
  assert.ok(Math.abs(a[3] - b[3] - 0.2) < 1e-6, 'the first sound waits for its at');
  assert.ok(near(a[2], 1), 'its first window plays from 1 s to its end at 2 s');
  // (the composition ends at 2 s, so the sound's 1.5 s from 0.5 end 2.5 s into its file)
  assert.ok(Math.abs(rest[3] - a[3] - 1) < 1e-6 && near(rest[2], 0.5), 'the next window starts on the sample after, and plays the rest');
  assert.ok(near(b[2], 0.3), 'the second plays out the rest of its dur');
  // the clock still counts whole frames from the playhead, every one of them reached
  const frames = r.seen.map((t) => Math.round(t * 30));
  assert.equal(frames[0], 9);
  assert.equal(frames.at(-1), 59);
  await page.close();
});

test('a stage stopped for a while lets its decoders go, and plays again from where it is asked', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  // every decoder the page opens, and whether it is closed yet
  await page.addInitScript(() => {
    const open = ((window as any).__open = new Set<VideoDecoder>());
    const Dec = VideoDecoder;
    (window as any).VideoDecoder = class extends Dec {
      constructor(init: VideoDecoderInit) {
        super(init);
        open.add(this);
      }
      close() {
        open.delete(this);
        super.close();
      }
    };
    (window as any).VideoDecoder.isConfigSupported = Dec.isConfigSupported.bind(Dec);
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any`);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'load', composition: 'coded' }), '*'));
  await page.waitForFunction(() => typeof window.TOTAL === 'number');
  const open = () => page.evaluate(() => ((window as any).__open as Set<unknown>).size);
  await page.evaluate(() => new Promise<void>((done) => window.MOGA.play(1.5, (t) => t === null && done())));
  assert.ok((await open()) >= 1, 'a decoder while it played');
  await page.waitForFunction(() => ((window as any).__open as Set<unknown>).size === 0, null, { timeout: 5000 });
  // playing again opens it again, and the frames are still the stills'
  const seen = await page.evaluate(async () => {
    const out: { n: number; target: number }[] = [];
    document.addEventListener('moga:frame', (e) => out.push((e as CustomEvent).detail));
    await new Promise<void>((done) => window.MOGA.play(1.5, (t) => t === null && done()));
    return out;
  });
  assert.ok(
    seen.some((s) => s.n === s.target && s.n >= 0),
    'frames painted after reopening',
  );
  await page.close();
});

test('a reference video plays in its own <video>: Play runs it and says its time, a frame pauses it there, it ends at its end (#377)', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  // the page's answers, as the Studio's web view hears them
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const w = window as any;
        w.heard = [];
        w.nsh = {
          postMessage: (m: string) => {
            const a = JSON.parse(m);
            w.heard.push(a);
            if (a.type === 'loaded') done();
          },
        };
        postMessage(JSON.stringify({ type: 'load', reference: 'media/coded.mp4', seq: 1 }), '*');
      }),
  );
  const times = () => page.evaluate(() => ((window as any).heard as { type: string; t?: number }[]).filter((a) => a.type === 'time').map((a) => a.t!));
  const at = () => page.evaluate(() => document.querySelector('video')!.currentTime);
  // its own sound is heard, at the listening volume the app sets
  const sound = () => page.evaluate(() => ({ muted: document.querySelector('video')!.muted, volume: document.querySelector('video')!.volume }));
  assert.deepEqual(await sound(), { muted: false, volume: 1 }, 'a reference video is not muted');
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'volume', volume: 0.5 }), '*'));
  await page.waitForFunction(() => document.querySelector('video')!.volume === 0.5);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'volume', volume: 0 }), '*'));
  await page.waitForFunction(() => document.querySelector('video')!.muted);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'volume', volume: 1 }), '*'));
  await page.waitForFunction(() => !document.querySelector('video')!.muted);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'play', t: 0.5 }), '*'));
  await page.waitForFunction(() => ((window as any).heard as { type: string }[]).filter((a) => a.type === 'time').length >= 10);
  const played = await times();
  assert.ok(
    played.every((t, i) => i === 0 || t > played[i - 1]!),
    'the time it says only goes forward',
  );
  assert.ok(played[0]! >= 0.5 && played.at(-1)! > played[0]! + 0.1, `it plays from where it was asked: ${played[0]} → ${played.at(-1)}`);
  // a frame (the playhead set while it plays, or Pause) stops it on that time
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'frame', t: 1 }), '*'));
  await page.waitForFunction(() => {
    const v = document.querySelector('video')!;
    return v.paused && !v.seeking && Math.abs(v.currentTime - 1) < 1e-3;
  });
  const said = (await times()).length;
  await page.waitForTimeout(300);
  assert.equal(await at(), 1, 'paused, it stays on the frame');
  assert.equal((await times()).length, said, 'paused, it says no time');
  // played near its end, it says it ended
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'play', t: 2.8 }), '*'));
  await page.waitForFunction(() => ((window as any).heard as { type: string }[]).some((a) => a.type === 'ended'), null, { timeout: 5000 });
  await page.close();
});

test('a clip the page cannot decode plays from its proxy, and every frame painted is the frame its still shows', async () => {
  const { makeProxy } = await import('../ops/proxy.ts');
  // the same numbered frames, as ProRes: no WebCodecs decoder, so without a proxy the layer keeps to stills
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `nullsrc=size=320x180:rate=24:duration=3,format=yuv444p,geq=lum='if(lt(X,W/2),16+mod(N,14)*16,16+floor(N/14)*16)':cb=128:cr=128`,
    '-c:v',
    'prores_ks',
    path.join(dir, 'media', 'master.mov'),
  ]);
  fs.writeFileSync(
    path.join(dir, 'compositions', 'master.json'),
    JSON.stringify({
      version: 1,
      meta: { width: 320, height: 180, fps: FPS, theme: 'dark' },
      scenes: [
        {
          id: 'one',
          start: 0,
          end: 2,
          layers: [{ id: 'clip', type: 'video', props: { src: '/media/master.mov', in: 0.4, start: 0.1, x: 160, y: 90, w: 320, h: 180 } }],
        },
      ],
    }),
  );
  assert.ok(await makeProxy(dir, 'media/master.mov'));
  const still = (n: number) => {
    const px = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      footageFrame(dir, 'media/master.mov', FPS, n),
      '-vf',
      'scale=2:1:flags=area,format=gray',
      '-f',
      'rawvideo',
      '-',
    ]);
    return code(px[0], px[1]);
  };
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  const asked: string[] = [];
  page.on('request', (r) => r.url().includes('/footage?') && asked.push(r.url()));
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any`);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'load', composition: 'master' }), '*'));
  await page.waitForFunction(() => typeof window.TOTAL === 'number');
  const seen = await page.evaluate(async () => {
    const out: { n: number; painted: boolean; left: number; right: number }[] = [];
    document.addEventListener('moga:frame', (e) => {
      const d = (e as CustomEvent).detail as { n: number; painted: boolean };
      const cv = (e.target as HTMLElement).querySelector('canvas')!;
      const copy = document.createElement('canvas');
      [copy.width, copy.height] = [cv.width, cv.height];
      copy.getContext('2d')!.drawImage(cv, 0, 0);
      const at = (x: number) => copy.getContext('2d')!.getImageData(x, cv.height >> 1, 1, 1).data[0];
      out.push({ n: d.n, painted: d.painted, left: at(cv.width >> 2), right: at((3 * cv.width) >> 2) });
    });
    await new Promise<void>((done) => window.MOGA.play(0, (t) => t === null && done()));
    return out;
  });
  const painted = seen.filter((s) => s.painted);
  assert.ok(painted.length > 40, `${painted.length} frames painted while playing`);
  for (const s of painted) assert.equal(code(s.left, s.right), still(s.n), `clip frame ${s.n}`);
  assert.ok(
    asked.some((u) => u.includes('bytes') && u.includes('proxy')),
    'played from the proxy',
  );
  await page.close();
});

test('the engine page decodes previews by element, reopens after a cut and reads full-sized pixels for export', async () => {
  const { makeProxy } = await import('../ops/proxy.ts');
  const src = 'media/portrait.mp4';
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=900x1500:rate=24:duration=0.5', '-c:v', 'libx264', path.join(dir, src)]);
  assert.ok(await makeProxy(dir, src));
  const page = await browser.newPage();
  try {
    await page.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/runtime/stage.html');
    // Studio also runs the engine inside a srcdoc frame, with its media served from the project's base URL.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          const frame = document.createElement('iframe');
          frame.onload = () => done();
          frame.srcdoc = '<base href="' + document.baseURI + '">';
          document.body.append(frame);
        }),
    );
    const studio = page.frames().find((frame) => frame.url() === 'about:srcdoc');
    assert.ok(studio);
    const decode = async (src: string) => {
      const { mediaDriver } = (await import('/runtime/engine-media.ts' as string)) as typeof import('../runtime/engine-media.ts');
      const received: { op: string; preview?: string; height?: number; times?: number[]; index?: number }[] = [];
      const errors: string[] = [];
      const delivered: number[] = [];
      let seeking = false;
      const request = (frames: number[]) => driver.want([{ src, preview: 'a', waited: true, frames }]);
      const driver = mediaDriver(
        async (req) => {
          if (seeking && req.op === 'frame' && req.preview === 'a') {
            delivered.push(Number(req.index));
            // a draw made before this frame landed still asks for it; a seek then takes the place of the rest
            if (delivered.length === 1) request([6, 7, 8, 9]);
            if (req.index === 7) request([10, 11]);
          }
          // the frame asked for; a decoder that holds its last frames back decodes on past it, and those are handed in too
          else if (req.op !== 'frame' || req.index === 4) received.push(req);
          return { answer: {} };
        },
        (file) => new URL('/' + file, document.baseURI).href,
        () => {},
        { planes: false, unplayable: (_, error) => errors.push(error) },
      );
      async function send(open: boolean, preview?: string) {
        const n = received.length;
        driver.want([{ src, preview, open, waited: true, frames: open ? [] : [4] }]);
        const end = performance.now() + 10000;
        while (!errors.length && received.length === n && performance.now() < end) await new Promise((r) => setTimeout(r, 10));
        if (!received[n]) throw new Error(errors.join(', ') || 'the engine received no ' + (open ? 'timing' : 'frame'));
      }
      await send(true, 'a');
      await send(false, 'a');
      await send(true, 'b');
      await send(false, 'b');
      // Exactly two drawings without a, then a new open for a on the third.
      await send(true, 'a');
      await send(false, 'a');
      seeking = true;
      request([6, 7, 8]);
      const end = performance.now() + 10000;
      while (!errors.length && !delivered.includes(11) && performance.now() < end) await new Promise((r) => setTimeout(r, 10));
      seeking = false;
      await send(true);
      await send(false);
      const sizes = received.map((r) => [r.preview ?? 'original', r.times?.length ?? r.height]);
      return { sizes, delivered, errors };
    };
    const expected = [
      ['a', 12],
      ['a', 1200],
      ['b', 12],
      ['b', 1200],
      ['a', 12],
      ['a', 1200],
      ['original', 12],
      ['original', 1500],
    ];
    for (const frame of [page.mainFrame(), studio]) {
      const result = await frame.evaluate(decode, src);
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.sizes, expected);
      // the frame being handed over is not decoded again, and the seek replaces 8 and 9
      assert.deepEqual(result.delivered, [6, 7, 10, 11]);
    }
  } finally {
    await page.close();
  }
});

test('the engine page keeps up with the clock on a clip with long GOPs, decoding each frame once (#1495)', async () => {
  // 1080p with a key frame every 250 frames (ffmpeg's default): a decoder started again at each frame drawn decodes from
  // the key frame each time and falls ever further behind
  const src = 'media/long-gop.mp4';
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=30:duration=6',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-g',
    '250',
    '-bf',
    '2',
    path.join(dir, src),
  ]);
  const page = await browser.newPage();
  try {
    await page.goto('http://127.0.0.1:' + (server.address() as { port: number }).port + '/runtime/stage.html');
    const got = await page.evaluate(async (src) => {
      const { mediaDriver } = (await import('/runtime/engine-media.ts' as string)) as typeof import('../runtime/engine-media.ts');
      const handed = new Set<number>();
      const errors: string[] = [];
      let opened = false;
      let handedTwice = 0;
      const driver = mediaDriver(
        async (req) => {
          if (req.op === 'clip') opened = true;
          if (req.op === 'frame') {
            if (handed.has(req.index as number)) handedTwice++;
            handed.add(req.index as number);
          }
          return { answer: {} };
        },
        (file) => new URL('/' + file, document.baseURI).href,
        () => {},
        { unplayable: (_, error) => errors.push(error) },
      );
      driver.want([{ src, open: true, frames: [], waited: true }]);
      while (!opened && !errors.length) await new Promise((r) => setTimeout(r, 10));
      // as the engine asks while playing (engine/src/media/mod.rs, Fed): at each frame drawn, that frame and the next 6
      // not handed in yet
      const lag: number[] = [];
      const t0 = performance.now();
      let drawn = -1;
      while (drawn < 150 && !errors.length) {
        const f = Math.floor(((performance.now() - t0) / 1000) * 30);
        if (f !== drawn) {
          drawn = f;
          const frames = [...Array(7).keys()].map((k) => f + k).filter((i) => !handed.has(i));
          driver.want([{ src, frames, waited: frames[0] === f }]);
          let newest = -1;
          for (const i of handed) if (i <= f && i > newest) newest = i;
          lag.push(f - newest);
        }
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { errors, lag, handed: handed.size, handedTwice };
    }, src);
    assert.deepEqual(got.errors, []);
    // after the first half second, the frame drawn has come (or the one before it) almost every time
    const late = got.lag.slice(15).filter((l) => l > 1);
    assert.ok(late.length <= 0.1 * got.lag.length, `late at ${late.length} of ${got.lag.length} frames drawn: ${got.lag.join(' ')}`);
    assert.ok(got.handed >= 150, `${got.handed} frames handed in`);
    assert.equal(got.handedTwice, 0);
  } finally {
    await page.close();
  }
});
