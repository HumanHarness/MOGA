// An export cut off again and again (ops/export-run.ts, ops/engine-draw.ts engineVideoOf): whatever of it is on the disk
// each time, the film that comes out in the end has every frame once and in its place, with its sound, and no frame that
// was kept is made again. The engine here is a script that writes the parts moga-gpu --segments does, of real pictures
// encoded without loss, and dies where the seed says; formal/export/Resume.tla checks the same over every order.
//   EXPORT_RUN_SEED=7 runs one seed, EXPORT_RUN_STEPS=200 runs that many films of each.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createContext } from '../ops/context.ts';
import { engineVideoOf } from '../ops/engine-draw.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { concatList, missing, partsIn, restOf } from '../ops/export-run.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

const standIn = { skip: process.platform === 'win32' && 'the stand-in engine is a script with a #! line' };
const SEEDS = process.env.EXPORT_RUN_SEED ? [Number(process.env.EXPORT_RUN_SEED)] : [1, 2, 3];
const FILMS = Number(process.env.EXPORT_RUN_STEPS) || 3;
const FRAMES = 40;

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const run = (args: string[]) => {
  const p = spawnSync(ffmpeg(), ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
};
const pictures = (args: string[], file: string) =>
  run([...args, '-i', file, '-map', '0:v', '-pix_fmt', 'yuv420p', '-f', 'framecrc', '-'])
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split(',').at(-1)!.trim());

const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-export-run-'));
after(() => fs.rmSync(tools, { recursive: true, force: true }));
const calls = path.join(tools, 'calls');
/** What the stand-in does: parts of `part` frames, dying once it has written `die` of them, in the middle of the next. */
const plan = (o: { part: number; die?: number; made?: string }) => fs.writeFileSync(path.join(tools, 'plan.json'), JSON.stringify(o));
const bin = path.join(tools, 'moga-gpu');
if (!standIn.skip)
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const a = process.argv.slice(2), v = (k) => a[a.indexOf(k) + 1];
const T = ${JSON.stringify(tools)};
if (a.includes('--summary')) {
  console.log(JSON.stringify({ composition: { id: 'film', width: 64, height: 36, fps: 30, duration: ${FRAMES / 30}, elements: [], sounds: [] }, diagnostics: [] }));
  process.exit(0);
}
const plan = JSON.parse(fs.readFileSync(T + '/plan.json', 'utf8')), dir = v('--segments'), made = plan.made ?? 'stand-in';
if (a.includes('--segments-by') && v('--segments-by') !== made) {
  console.error('moga-gpu: ' + dir + ' has segments made by another encoder');
  process.exit(1);
}
const from = Number(v('--from')), to = Number(v('--to')) + 1;
let wrote = 0;
for (let f = from; f < to; f += plan.part) {
  const end = Math.min(f + plan.part, to), name = [f, end].map((k) => String(k).padStart(8, '0')).join('-');
  if (wrote++ === plan.die) {
    fs.writeFileSync(path.join(dir, 'writing-1.mp4'), 'half');
    console.error('moga-gpu: killed');
    process.exit(1);
  }
  fs.appendFileSync(T + '/calls', f + ' ' + end + '\\n');
  const file = path.join(dir, name + '.mp4');
  const r = spawnSync(${JSON.stringify(ffmpeg())}, ['-y', '-v', 'error', '-ss', String((f - 0.5) / 30), '-i', T + '/film.mkv', '-frames:v', String(end - f), '-c:v', 'libx264', '-qp', '0', file]);
  if (r.status) { console.error(String(r.stderr)); process.exit(1); }
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify({ from: f, to: end, bytes: fs.statSync(file).size, made, light: null }));
  console.error('moga-gpu: segment ' + f + ' ' + end);
}
console.log(dir + ': ' + (to - from) + ' frames of 64x36 with stand-in in 0.1 s');
`,
    { mode: 0o755 },
  );

const FILM = `export default (
  <Composition id="film" width={64} height={36} fps={30} duration={${FRAMES / 30}}>
    <Rect id="card" x={32} y={18} w={10} h={10} fill="#ff0000" />
    <Image id="photo" src="photo.png" x={10} y={10} w={4} h={4} />
  </Composition>
);
`;
/** Says in the project's media table what each file was recorded in. */
const recorded = (dir: string, files: Record<string, string>) => {
  fs.mkdirSync(path.join(dir, 'library'), { recursive: true });
  const table = Object.entries(files).map(([at, colour], i) => [`f${i}`, { path: at, bytes: 0, hash: '', colour }]);
  fs.writeFileSync(path.join(dir, 'library', 'media.json'), JSON.stringify(Object.fromEntries(table)));
};
let whole: string[];
const env = process.env.MOGA_GPU;
function project(t: { after: (f: () => void) => void }) {
  process.env.MOGA_GPU = bin;
  t.after(() => {
    if (env === undefined) delete process.env.MOGA_GPU;
    else process.env.MOGA_GPU = env;
  });
  if (!whole) {
    run([
      '-f',
      'lavfi',
      '-i',
      'color=s=64x36:r=30,geq=lum=mod(N*5+X\\,255):cb=128:cr=128',
      '-frames:v',
      String(FRAMES),
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'ffv1',
      '-g',
      '1',
      `${tools}/film.mkv`,
    ]);
    whole = pictures([], `${tools}/film.mkv`);
    assert.equal(new Set(whole).size, FRAMES);
  }
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const film = path.join(dir, 'compositions', 'film.tsx');
  const photo = path.join(dir, 'photo.png');
  fs.writeFileSync(film, FILM);
  run(['-f', 'lavfi', '-i', 'color=c=red:s=4x4', '-frames:v', '1', photo]);
  fs.writeFileSync(calls, '');
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const render = (more = {}) => registry.run('render', { composition: 'film', out: 'film.mp4', ...more }, ctx) as Promise<{ rendered: number; cached: number }>;
  const kept = () => fs.readdirSync(dir).filter((f) => f.endsWith('.export'));
  const list = (more = {}) =>
    registry.run('unfinished_exports', more, ctx) as Promise<{ id: string; done: number; total: number; out: string; input: object }[]>;
  return { dir, film, photo, render, list, kept, out: path.join(dir, 'film.mp4') };
}

for (const seed of SEEDS)
  test(`however often it is cut off, the film has every frame once: seed ${seed}`, standIn, async (t) => {
    for (let k = 0; k < FILMS; k++) {
      const r = random(seed * 7919 + k);
      const { dir, render, list, kept, out } = project(t);
      const have = () => kept().flatMap((d) => partsIn(path.join(dir, d)));
      for (let cut = 0; ; cut++) {
        const at = `seed ${seed}, film ${k}, run ${cut}`;
        const before = have();
        fs.writeFileSync(calls, '');
        const die = cut < 4 && r() < 0.8 ? Math.floor(r() * 3) : undefined;
        plan({ part: 3 + Math.floor(r() * 12), die });
        const done = await render().catch((e: Error) => e);
        const made = fs
          .readFileSync(calls, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => l.split(' ').map(Number) as [number, number]);
        for (const [a, b] of made) assert.ok(!before.some((p) => a < p.to && p.from < b), `frames ${a}-${b} were made again: ${at}`);
        if (!(done instanceof Error)) {
          assert.deepEqual(pictures([], out), whole, at);
          assert.equal(done.rendered + done.cached, FRAMES, at);
          break;
        }
        assert.match(done.message, /killed/, at);
        assert.ok(!fs.existsSync(out), at);
        const parts = have();
        assert.equal(
          (await list())[0]?.done ?? 0,
          parts.reduce((n, p) => n + p.to - p.from, 0),
          at,
        );
        // a power cut loses what was not yet on the disk: the end of a part, or the note that it is there
        const lost = r() < 0.4 ? parts[Math.floor(r() * parts.length)] : undefined;
        if (lost && r() < 0.5) fs.truncateSync(lost.file, 10);
        else if (lost) fs.rmSync(lost.file.replace(/mp4$/, 'json'));
      }
      assert.deepEqual([kept(), await list()], [[], []]);
    }
  });

test('an export goes on as the composition was only when asked, and not with other media, another encoder or engine', standIn, async (t) => {
  const { dir, film, photo, render, list, kept, out } = project(t);
  const cutOff = async () => {
    plan({ part: 10, die: 2 });
    await assert.rejects(() => render({ unfinished: 'restart' }), /kept: render it again/);
  };
  await cutOff();
  assert.deepEqual(
    (await list()).map(({ done, total, out }) => ({ done, total, out })),
    [{ done: 20, total: FRAMES, out: 'film.mp4' }],
  );
  plan({ part: 10, made: 'another' });
  await assert.rejects(() => render(), { code: 'export/engine' });
  plan({ part: 10 });
  fs.writeFileSync(film, FILM.replace('ff0000', '00ff00'));
  await assert.rejects(() => render(), { code: 'export/changed' });
  // asked for with what the list says it was, as the Studio does
  assert.equal((await render({ ...(await list())[0]!.input, unfinished: 'continue' })).cached, 20);

  // what the project says the photo was recorded in changes how it is drawn; another file's does not
  await cutOff();
  plan({ part: 10 });
  recorded(dir, { 'photo.png': 'slog3-sgamut3cine', 'other.png': 'slog3-sgamut3cine' });
  await assert.rejects(() => render(), { code: 'export/changed' });
  recorded(dir, { 'other.png': 'slog3-sgamut3cine' });
  assert.equal((await render()).cached, 20);

  await cutOff();
  plan({ part: 10 });
  fs.utimesSync(photo, 1, 1);
  for (const unfinished of [undefined, 'continue'])
    await assert.rejects(() => render({ unfinished }), {
      code: 'export/inputs',
      args: { name: 'photo.png' },
    });
  assert.equal((await render({ unfinished: 'restart' })).cached, 0);

  await cutOff();
  plan({ part: 10 });
  fs.utimesSync(bin, 1, 1);
  await assert.rejects(() => render(), { code: 'export/engine' });
  const [one] = await list();
  assert.deepEqual(await list({ drop: one!.id }), []);
  assert.deepEqual(kept(), []);
  assert.deepEqual(pictures([], out), whole);
});

test('other settings are another export', standIn, async (t) => {
  const { render, list, kept } = project(t);
  plan({ part: 10, die: 1 });
  await assert.rejects(() => render());
  await assert.rejects(() => render({ quality: 'draft' }));
  assert.equal((await list()).length, 2);
  assert.equal(kept().length, 2);
});

test('the gaps are what no part has, and the room is counted for the parts and the film they are joined into', () => {
  assert.deepEqual(
    missing(
      [
        { from: 2, to: 4 },
        { from: 4, to: 6 },
        { from: 8, to: 9 },
      ],
      0,
      10,
    ),
    [
      [0, 2],
      [6, 8],
      [9, 10],
    ],
  );
  assert.deepEqual(missing([], 5, 9), [[5, 9]]);
  const part = { from: 0, to: 1, bytes: 1000 };
  assert.equal(restOf([], 4), 0, 'nothing says yet how large the film comes out');
  assert.equal(restOf([part], 4), 3 * part.bytes + 4 * part.bytes);
  assert.match(concatList([{ from: 0, to: 30, file: "a/it's.mp4" }], 29.97), /file 'a\/it'\\''s\.mp4'\nduration 1\.001000/);
});

test(
  'the engine’s own parts join into the film it makes in one go: its frames, its sound and its light',
  { skip: !fs.existsSync(engineBinary()) && 'moga-gpu is not built' },
  async () => {
    const dir = tmpProject();
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', path.join(dir, 'tone.wav')]);
    // brighter in its second half, so no one part has the light of the film
    fs.writeFileSync(
      path.join(dir, 'compositions', 'film.tsx'),
      `export default (
  <Composition id="film" background="#202020" width={320} height={180} fps={29.97} duration={2}>
    <Rect id="card" x={160} y={90} w={100} h={100} fill="#ffffff" opacity={[{ at: 0, value: 0.2 }, { at: 1.9, value: 1 }]} />
    <Audio id="tone" src="tone.wav" />
  </Composition>
);
`,
    );
    const make = async (name: string, seconds: number) => {
      const out = path.join(dir, name);
      const encode = { codec: 'h265', colour: 'pq', preset: 'ultrafast', keyframe: 0.3 } as const;
      await engineVideoOf(dir, 'compositions/film.tsx', {
        out,
        encode,
        range: { fromFrame: 0, toFrame: 60, from: 0, to: 2.002, frames: 60 },
        kept: { input: {}, seconds },
      });
      const show = [
        '-show_entries',
        'stream=codec_type,color_transfer,nb_read_packets,start_time:stream_side_data=max_content,max_average',
        '-count_packets',
        '-of',
        'json',
      ];
      const probe = spawnSync('ffprobe', ['-v', 'error', ...show, out], { encoding: 'utf8' });
      const heard = run(['-i', out, '-map', '0:a', '-f', 'md5', '-']);
      return { streams: JSON.parse(probe.stdout).streams, heard };
    };
    const whole = await make('whole.mp4', 1000);
    const video = whole.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    assert.equal(video.nb_read_packets, '60');
    assert.ok(
      video.side_data_list?.some((d: { max_content?: number }) => d.max_content! > 0),
      JSON.stringify(video),
    );
    assert.deepEqual(await make('parts.mp4', 0), whole);
  },
);

test(
  'every frame of an export is drawn with what its media was said to be recorded in when it began',
  { skip: !fs.existsSync(engineBinary()) && 'moga-gpu is not built' },
  async () => {
    const dir = tmpProject();
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    run(['-f', 'lavfi', '-i', 'color=c=gray:s=160x90', '-frames:v', '1', path.join(dir, 'photo.png')]);
    fs.writeFileSync(
      path.join(dir, 'compositions', 'film.tsx'),
      `export default (
  <Composition id="film" width={160} height={90} fps={30} duration={2}>
    <Image id="photo" src="photo.png" x={80} y={45} w={160} h={90} />
  </Composition>
);
`,
    );
    const make = async (name: string, unfinished?: 'continue', cut?: AbortController) => {
      const out = path.join(dir, name);
      const onFrame = (n: number) => n >= 20 && cut?.abort();
      const range = { fromFrame: 0, toFrame: 60, from: 0, to: 2, frames: 60 };
      const encode = { codec: 'h264', keyframe: 0.3 } as const;
      await engineVideoOf(dir, 'compositions/film.tsx', { out, encode, range, onFrame, kept: { input: {}, seconds: 0, unfinished } }, cut?.signal);
      return pictures([], out);
    };
    const before = await make('before.mp4');
    await assert.rejects(() => make('cut.mp4', undefined, new AbortController()));
    recorded(dir, { 'photo.png': 'slog3-sgamut3cine' });
    assert.notDeepEqual(await make('after.mp4'), before, 'what it was recorded in shows');
    assert.deepEqual(await make('cut.mp4', 'continue'), before);
  },
);
