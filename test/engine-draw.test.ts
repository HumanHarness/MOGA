// A TSX composition drawn by the engine (ops/engine-draw.ts) for still, look, preview and render: the same answers as
// a JSON composition gets, its times read from the TSX file. The engine here is a stand-in that answers as moga-gpu
// does (a summary, PNG frames, an MP4), so the test runs without building it; with moga-gpu built
// (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU), one more test draws a real frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Effect } from 'effect';
import { tmpProject } from './helpers.ts';
import * as history from '../ops/history.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { range, toFrame } from '../ops/registry/inputs.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { setMemoryCap, UI_GIB } from '../ops/memory.ts';
import { reservePlace } from '../ops/memory-ledger.ts';
import { engineStills } from '../ops/engine-draw.ts';
import { engineBinary, engineMemoryArgs } from '../ops/engine-render.ts';

const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Rect id="ground" w={320} h={180} x={160} y={90} fill="#202020" />
    <Rect id="card" start={1} duration={2} w={100} h={60} x={[{ at: 0, value: 60 }, { at: 2, value: 260 }]} y={90} fill="#ff0000" />
  </Composition>
);
`;

// Windows starts no script by its #! line; the tests with the real moga-gpu below run there
const standIn = { skip: process.platform === 'win32' && 'the stand-in engine is a script with a #! line' };

// the stand-in: --summary, --out (frames from..to by step), --segments (from..to as one part of an export)
const fake = (dir: string, mode: 'current' | 'legacy' | 'sound' | 'stuck' = 'current') => {
  const png = path.join(dir, 'frame.png');
  spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=32x18', '-frames:v', '1', png]);
  const bin = path.join(dir, 'moga-gpu');
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const a = process.argv.slice(2), v = (k) => a[a.indexOf(k) + 1], has = (k) => a.includes(k);
fs.appendFileSync(${JSON.stringify(path.join(dir, 'calls'))}, a.join(' ') + '\\n');
const mode = ${JSON.stringify(mode)};
if (has('--serve')) {
  // the engine protocol: { width, height } and RGBA for pixels, a 4-byte length before each part
  let buf = Buffer.alloc(0), json = null;
  const put = (o, bytes = Buffer.alloc(0)) => {
    for (const b of [Buffer.from(JSON.stringify(o)), bytes]) {
      const n = Buffer.alloc(4);
      n.writeUInt32LE(b.length);
      process.stdout.write(Buffer.concat([n, b]));
    }
  };
  process.stdin.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      const part = buf.subarray(4, 4 + buf.readUInt32LE(0));
      buf = buf.subarray(4 + part.length);
      if (!json) { json = JSON.parse(part.toString()); continue; }
      const req = json;
      json = null;
      if (req.op === 'load') put({ diagnostics: [], memoryProtocol: mode==='legacy'?undefined:1 });
      else if (req.op === 'meta') put({ width: 320, height: 180, rate: { num: 30, den: 1 }, frames: 120, duration: 4 });
      else if (req.op === 'pageBake') put({ pages: [], none: true });
      else if (req.op === 'pixels') put({ width: 32, height: 18 }, Buffer.alloc(32 * 18 * 4, 255));
      else put({ error: 'not ' + req.op });
    }
  });
  return;
}
if (has('--summary')) {
  console.log(JSON.stringify({ composition: { id: 'film', width: 320, height: 180, fps: 30, duration: 4, elements: [], sounds: mode==="sound"?[{video:true,src:"media/a.mp4",dur:4}]:[] }, diagnostics: [] }));
  process.exit(0);
}
const from = Number(v('--from')), to = Number(v('--to'));
if (mode==='legacy') { console.error('unknown argument --memory-budget'); process.exit(1); }
if (has('--segments')) {
  const dir = v('--segments'), name = [from, to + 1].map((k) => String(k).padStart(8, '0')).join('-');
  const mp4 = path.join(dir, name + '.mp4');
  // the first encode never ends: what it wrote so far is there
  const first = path.join(path.dirname(process.argv[1]), 'first');
  if (mode === 'stuck' && !fs.existsSync(first)) {
    fs.writeFileSync(first, '');
    fs.writeFileSync(path.join(dir, 'writing-1.mp4'), 'half');
    setInterval(() => {}, 1000);
    return;
  }
  const n = to - from + 1;
  const r = spawnSync(${JSON.stringify(ffmpeg())}, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=30', '-frames:v', String(n), '-pix_fmt', 'yuv420p', mp4]);
  if (!r.status) fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify({ from, to: to + 1, bytes: fs.statSync(mp4).size, made: 'stand-in', light: null }));
  if (r.status) process.exit(1);
  if (process.env.MOGA_PROGRESS) for (const k of [1, n - 1]) console.error('moga-gpu: encoded ' + k);
  console.log(dir + ': ' + n + ' frames of 320x180 with stand-in in 0.1 s');
  process.exit(0);
}
for (const f of v('--at').split(',')) fs.copyFileSync(${JSON.stringify(png)}, path.join(v('--out'), String(f).padStart(5, '0') + '.png'));
`,
  );
  fs.chmodSync(bin, 0o755);
  return bin;
};

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  return { dir, ctx: createContext(dir) };
}
const withGpu = async (bin: string, f: () => Promise<void>) => {
  const old = process.env.MOGA_GPU;
  process.env.MOGA_GPU = bin;
  try {
    await f();
  } finally {
    if (old === undefined) delete process.env.MOGA_GPU;
    else process.env.MOGA_GPU = old;
  }
};

test('times of a TSX composition come from its file: its fps, its length and an element’s window', () => {
  const { ctx } = project();
  const i = { composition: 'film' };
  assert.deepEqual(range(ctx, i), { fromFrame: 0, toFrame: 120, from: 0, to: 4, frames: 120 });
  assert.deepEqual(range(ctx, { ...i, element: 'card' }), { fromFrame: 30, toFrame: 90, from: 1, to: 3, frames: 60 });
  assert.equal(range(ctx, { ...i, from: 0.5, to: '45f' }).toFrame, 45);
  assert.equal(toFrame(ctx, i, 2), 60);
  assert.equal(toFrame(ctx, i, 99), 119);
  assert.throws(() => range(ctx, { ...i, element: 'nothing' }), /not found/);
});

test('still, look, preview and render of a TSX composition go to the engine', standIn, async () => {
  const { dir, ctx } = project();
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-'));
  await withGpu(fake(tools), async () => {
    const stills = (await registry.run('still', { composition: 'film', t: [0, 1.5] }, ctx)) as { frame: number; t: number; file: string }[];
    assert.deepEqual(
      stills.map((s) => [s.frame, s.t]),
      [
        [0, 0],
        [45, 1.5],
      ],
    );
    for (const s of stills) assert.ok(fs.existsSync(path.join(dir, s.file)), s.file);

    const look = (await registry.run('look', { composition: 'film', element: 'card', grid: '2x2' }, ctx)) as { file: string; frames: { frame: number }[] };
    assert.deepEqual(
      look.frames.map((f) => f.frame),
      [30, 50, 69, 89],
    );
    assert.ok(fs.existsSync(path.join(dir, look.file)));

    const preview = (await registry.run('preview', { composition: 'film', from: 1, to: 2, strip: 3, scale: 0.5 }, ctx)) as {
      video: string;
      file: string;
      frames: number;
    };
    assert.equal(preview.frames, 30);
    assert.ok(fs.existsSync(path.join(dir, preview.video)) && fs.existsSync(path.join(dir, preview.file)));

    const render = (await registry.run('render', { composition: 'film', to: 1 }, ctx)) as { out: string; frames: number; width: number };
    assert.equal(render.frames, 30);
    assert.equal(render.width, 320);
    assert.ok(fs.existsSync(path.join(dir, render.out)));
  });
  const calls = fs.readFileSync(path.join(tools, 'calls'), 'utf8');
  // stills from the project's engine kept running (ops/engine-session.ts), started once for the still and the look
  assert.deepEqual(
    calls.split('\n').filter((line) => line.startsWith('--serve ')),
    [['--serve', '--media', dir, ...engineMemoryArgs()].join(' ')],
    calls,
  );
  assert.match(calls, /--from 0 --to 29 --segments/);
});

test('no frames asked for is no stills, with no engine started to draw them', standIn, async () => {
  const { dir } = project();
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-'));
  await withGpu(fake(tools), async () => {
    assert.deepEqual(await engineStills(dir, 'compositions/film.tsx', [], { outDir: path.join(dir, 'out') }), []);
  });
  assert.doesNotMatch(fs.readFileSync(path.join(tools, 'calls'), 'utf8'), /--at/);
});

test('several videos count their frames as one, from the first to the last', standIn, async () => {
  const { dir, ctx } = project();
  await withGpu(fake(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-'))), async () => {
    const seen: [number, number][] = [];
    const item = (out: string, to: string) => {
      const part = range(ctx, { composition: 'film', to });
      return { target: { composition: 'film' }, options: { out: path.join(dir, out), range: part } };
    };
    await Effect.runPromise(ctx.renderer.videosE([item('a.mp4', '10f'), item('b.mp4', '20f')], (done, total) => seen.push([done, total])));
    assert.deepEqual(
      seen.map(([done]) => done),
      [1, 9, 10, 11, 29, 30],
    );
    assert.ok(seen.every(([, total]) => total === 30));
  });
});

test('a cancelled render is over once its unfinished file is gone, so the next one of that file keeps its own', { ...standIn, timeout: 30_000 }, async (t) => {
  const { dir, ctx } = project();
  t.after(() => ctx.renderer.close());
  await withGpu(fake(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-')), 'stuck'), async () => {
    const i = { composition: 'film', to: 1, out: 'out/film.mp4' };
    const out = path.join(dir, 'out');
    const files = () => (fs.existsSync(out) ? fs.readdirSync(out) : []).filter((f) => f.includes('film'));
    const job = (await registry.run('render', { ...i, background: true }, { ...ctx, surface: 'http' })) as { id: string };
    while (!files().some((f) => fs.existsSync(path.join(out, f, 'writing-1.mp4')))) await new Promise((r) => setTimeout(r, 20));
    assert.equal(((await registry.run('cancel', { job: job.id }, ctx)) as { status: string }).status, 'cancelled');
    assert.deepEqual(files(), []);
    assert.equal(((await registry.run('render', i, ctx)) as { frames: number }).frames, 30);
    assert.deepEqual(files(), ['film.mp4']);
  });
});

test('render sends the HEVC speed hint only on request and keeps the chosen colour and rate', standIn, async () => {
  const { ctx } = project();
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-'));
  await withGpu(fake(tools), async () => {
    const range = { composition: 'film', to: '2f' };
    await registry.run('render', { ...range, quality: 'draft', encode: { codec: 'h265', preset: 'ultrafast' } }, ctx);
    await registry.run('render', { ...range, encode: { codec: 'h265', colour: 'pq', bitrate: 16000, prioritizeSpeed: true } }, ctx);
    await registry.run('render', { ...range, encode: { codec: 'h264', prioritizeSpeed: true } }, ctx);
  });
  const calls = fs
    .readFileSync(path.join(tools, 'calls'), 'utf8')
    .split('\n')
    .filter((line) => line.includes('--segments'));
  assert.equal(calls.length, 3);
  assert.doesNotMatch(calls[0], /--prioritize-speed/);
  assert.match(calls[0], /--crf 26/);
  assert.match(calls[1], /--codec h265 --colour pq/);
  assert.match(calls[1], /--bitrate 16000/);
  assert.match(calls[1], /--prioritize-speed/);
  assert.doesNotMatch(calls[2], /--prioritize-speed/);
});

const real = engineBinary();
test('the engine draws a TSX composition’s frame', { skip: !fs.existsSync(real) && 'moga-gpu is not built' }, async () => {
  const { dir, ctx } = project();
  await withGpu(real, async () => {
    const [s] = (await registry.run('still', { composition: 'film', t: [2] }, ctx)) as { file: string }[];
    // the plate is half way across at 2 s: red at (160, 90), the ground beside it
    const px = (x: number, y: number) =>
      spawnSync(ffmpeg(), ['-v', 'error', '-i', path.join(dir, s!.file), '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {
        encoding: 'buffer',
      }).stdout as Buffer;
    assert.ok(px(160, 90)[0]! > 200 && px(160, 90)[1]! < 60, `plate: ${[...px(160, 90)]}`);
    assert.ok(px(20, 20)[0]! < 60, `ground: ${[...px(20, 20)]}`);
  });
});

test(
  'text is drawn by an engine and a project that are both outside MOGA’s folder, as in the desktop app',
  { skip: !fs.existsSync(real) && 'moga-gpu is not built' },
  async () => {
    const { dir, ctx } = project();
    const text = film.replace(/    <Rect id="card".*\n/, '    <Text id="line" x={160} y={90} size={60} color="#ffffff" text="MOGA 字幕" />\n');
    fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), text);
    const bin = path.join(tmpProject(), path.basename(real));
    fs.copyFileSync(real, bin);
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      await withGpu(bin, async () => {
        const [s] = (await registry.run('still', { composition: 'film', t: [2] }, ctx)) as { file: string; noGlyph?: string }[];
        const made = (await registry.run('render', { composition: 'film', to: 0.1 }, ctx)) as { out: string };
        assert.equal(s!.noGlyph, undefined);
        for (const file of [s!.file, made.out]) {
          const px = spawnSync(ffmpeg(), ['-v', 'error', '-i', path.resolve(dir, file), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).stdout;
          assert.ok(
            px.some((v) => v > 200),
            `no text in ${file}`,
          );
        }
      });
    } finally {
      process.chdir(cwd);
    }
  },
);

test(
  'look against draws a TSX composition as it was, with the components it had then, beside it now',
  { skip: !fs.existsSync(real) && 'moga-gpu is not built' },
  async () => {
    const { dir, ctx } = project();
    const file = path.join(dir, 'compositions', 'film.tsx');
    const plate = path.join(dir, 'components', 'plate.tsx');
    const part = (fill: string) =>
      `export default function Plate() {\n  return (\n    <Group id="plate">\n      <Rect id="face" w={100} h={60} x={160} y={90} fill="${fill}" />\n    </Group>\n  );\n}\n`;
    fs.mkdirSync(path.dirname(plate), { recursive: true });
    fs.writeFileSync(plate, part('#ff0000'));
    fs.writeFileSync(file, `import Plate from '../components/plate.tsx';\n\n` + film.replace(/    <Rect id="card".*\n/, '    <Plate id="card" />\n'));
    const then = history.checkpoint(ctx.project)!;
    // only the component changes: the composition's own file is the same in both versions
    fs.writeFileSync(plate, part('#0000ff'));
    history.checkpoint(ctx.project);
    await withGpu(real, async () => {
      const seen = (await registry.run('look', { composition: 'film', t: [1, 2], against: then }, ctx)) as {
        against: string;
        frames: { frame: number; changed: number }[];
      };
      assert.equal(seen.against, then);
      assert.deepEqual(
        seen.frames.map((f) => f.frame),
        [30, 60],
      );
      for (const f of seen.frames) assert.ok(f.changed > 0.05 && f.changed < 0.5, `only the plate changed: ${f.changed}`);
      // the project's own files are as they were
      assert.match(fs.readFileSync(plate, 'utf8'), /#0000ff/);
      const same = (await registry.run('look', { composition: 'film', t: 1, against: history.head(ctx.project)!.id }, ctx)) as {
        frames: { changed: number }[];
      };
      assert.equal(same.frames[0]!.changed, 0);
    });
  },
);

test('a TSX composition’s render carries its sounds, each faded out where it ends', { skip: !fs.existsSync(real) && 'moga-gpu is not built' }, async () => {
  const { dir, ctx } = project();
  // a second of a 440 Hz tone (ffmpeg's sine is at 1/8), half as loud, from 0.5 s, fading out over its last half second
  spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1', '-ac', '2', path.join(dir, 'tone.wav')]);
  fs.writeFileSync(
    path.join(dir, 'compositions', 'film.tsx'),
    film.replace('  </Composition>', '    <Audio id="tone" src="tone.wav" start={0.5} volume={0.5} fadeOut={0.5} />\n  </Composition>'),
  );
  await withGpu(real, async () => {
    const render = (await registry.run('render', { composition: 'film', to: 2 }, ctx)) as { out: string };
    const pcm = spawnSync(ffmpeg(), ['-v', 'error', '-i', path.join(dir, render.out), '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], {
      encoding: 'buffer',
      maxBuffer: 1 << 26,
    }).stdout as Buffer;
    const x = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
    assert.ok(Math.abs(x.length / 48000 - 2) < 0.05, `${x.length / 48000} s of sound`);
    const rms = (a: number, b: number) => {
      let sum = 0;
      for (let i = Math.round(a * 48000); i < Math.round(b * 48000); i++) sum += x[i]! ** 2;
      return Math.sqrt(sum / ((b - a) * 48000));
    };
    const full = 0.5 / 8 / Math.SQRT2;
    assert.ok(rms(0, 0.45) < full / 50, `before it starts: ${rms(0, 0.45)}`);
    assert.ok(Math.abs(rms(0.6, 0.9) / full - 1) < 0.05, `at its volume: ${rms(0.6, 0.9)} against ${full}`);
    // fading from 1 s to 0 at 1.5 s, where its file ends, not where the composition does
    assert.ok(Math.abs(rms(1.2, 1.3) / full - 0.5) < 0.1, `half way out: ${rms(1.2, 1.3) / full}`);
    assert.ok(rms(1.55, 1.95) < full / 50, `after it ends: ${rms(1.55, 1.95)}`);
    // at half size: drawn at it (moga-gpu --size), the sound as long as the picture
    const half = (await registry.run('render', { composition: 'film', to: 2, scale: 0.5, out: 'out/half.mp4' }, ctx)) as { out: string; width: number };
    assert.equal(half.width, 160);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,duration', '-of', 'json', path.join(dir, half.out)], {
      encoding: 'utf8',
    });
    const streams = (JSON.parse(probe.stdout) as { streams: { codec_type: string; width?: number; height?: number; duration: string }[] }).streams;
    const video = streams.find((x) => x.codec_type === 'video')!;
    const audio = streams.find((x) => x.codec_type === 'audio')!;
    assert.deepEqual([video.width, video.height], [160, 90]);
    // AAC ends on a whole frame of 1,024 samples (21 ms at 48 kHz)
    assert.ok(Math.abs(Number(audio.duration) - Number(video.duration)) < 0.025, `sound ${audio.duration} s, picture ${video.duration} s`);
  });
});

test(
  'local and installed TSX definitions render independently and leave no composition behind',
  { skip: !fs.existsSync(real) && 'moga-gpu is not built' },
  async () => {
    const dir = tmpProject();
    const ctx = createContext(dir);
    const run = (op: string, i: Record<string, unknown>): Promise<any> => registry.run(op, i, ctx);
    const imports = ['../components/card.tsx', '@demo/pack/card.tsx'];
    for (const [i, file] of ['components/card.tsx', 'packages/@demo/pack/card.tsx'].entries()) {
      const dest = path.join(dir, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(
        dest,
        `export const params = {size: {type:'number', default:${i ? 400 : 120}}};
export default function Card() {return <Rect id="box" w={size} h={120} fill="#ff0000" />;}`,
      );
    }
    const before = fs.readdirSync(path.join(dir, 'compositions'));
    await withGpu(real, async () => {
      const read = async (component: string, extra = {}) => {
        const [f] = await run('still', { component, t: [1], ...extra });
        assert.equal(f.frame, 30);
        return fs.readFileSync(path.join(dir, f.file));
      };
      const component = '../components/timed.tsx';
      fs.writeFileSync(
        path.join(dir, 'components/timed.tsx'),
        `export const meta = {"preview":{"duration":4,"fps":24}};
export const params = {};
export default function Timed() {return <Rect id="box" w={120} h={120} fill="#ff0000" />;}`,
      );
      const late = await run('look', { component, t: ['72f', 3.5, 4] });
      assert.deepEqual(
        late.frames.map((f: { frame: number }) => f.frame),
        [72, 84, 95],
      );
      assert.equal((await run('still', { component, t: [3], dur: 1 }))[0].frame, 23);
      const a = await read(imports[0]!);
      const b = await read(imports[1]!);
      const card = await read(imports[0]!, { cover: true, width: 320 });
      assert.equal(card.subarray(8, 12).toString(), 'WEBP');
      await assert.rejects(read(imports[0]!, { width: 320 }), /width is for a cover/);
      const { PNG } = await import('pngjs');
      const px = PNG.sync.read(a);
      const centre = ((px.height / 2) * px.width + px.width / 2) * 4;
      assert.deepEqual([...px.data.subarray(centre, centre + 4)], [255, 0, 0, 255]);
      assert.notDeepEqual(a, b);
      assert.deepEqual(await read(imports[0]!, { attrs: { size: 400 } }), b);
      const pic = await run('look', { component: imports[1], t: ['45f', 0, 1] });
      assert.deepEqual(
        pic.frames.map((f: any) => f.frame),
        [45, 0, 30],
      );
      assert.ok(fs.existsSync(path.join(dir, pic.file)));
      assert.equal((await run('look', { component: imports[0], t: 1 })).frames[0].frame, 30);
      const grid = await run('look', { component: imports[0], from: 1, to: 1.5, grid: '2x1' });
      assert.deepEqual(
        grid.frames.map((f: any) => f.frame),
        [30, 44],
      );
      fs.writeFileSync(path.join(dir, 'components/broken.tsx'), 'export const params = {}; export default function Broken(){return <NoSuchElement />;}');
      await assert.rejects(run('still', { component: '../components/broken.tsx', t: [0] }));
    });
    assert.deepEqual(fs.readdirSync(path.join(dir, 'compositions')), before);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'out/tmp/compositions')), []);
  },
);

test('a TSX video probe reports media/memory through the render job', standIn, async (t) => {
  const { dir, ctx } = project();
  t.after(() => ctx.renderer.close());
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/a.mp4'), 'probe must be refused before reading');
  const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-'));
  await withGpu(fake(tools, 'sound'), async () => {
    setMemoryCap(UI_GIB);
    t.after(() => setMemoryCap(0));
    // one probe runs even in a full pool: another job here is using that place
    const place = reservePlace('ffprobe', 1);
    assert.ok(place);
    t.after(place);
    const r = ctx.renderer;
    const out = path.join(dir, 'film.mp4');
    const job = r.start('render', {}, () => r.videoE({ composition: 'film' }, { out, range: range(ctx, { composition: 'film' }) }));
    const failed = await r.wait(job.id);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.code, 'media/memory', failed.error);
    assert.equal(fs.existsSync(out), false);
  });
});
test('an old engine cannot silently ignore the serve budget or fail with an opaque argument error', standIn, async (t) => {
  const { ctx } = project();
  t.after(() => ctx.renderer.close());
  await withGpu(fake(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-')), 'legacy'), async () => {
    await assert.rejects(async () => registry.run('still', { composition: 'film', t: [0] }, ctx), /update MOGA_GPU/);
    await assert.rejects(async () => registry.run('render', { composition: 'film', to: 1 }, ctx), /update MOGA_GPU/);
  });
});
