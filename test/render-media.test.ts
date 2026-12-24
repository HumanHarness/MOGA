// Render tests, part 3: examples and marks, video and sound, the frame grabber, code rules, a kept stage page.
// They need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { patchJson } from './patch-json.ts';

const ctx = createContext(jsonProject());
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const probe = (f: string) => {
  const [w, h, n] = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=width,height,nb_read_frames',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, f),
  ])
    .toString()
    .trim()
    .split(',');
  return { w: +w, h: +h, frames: +n };
};
after(() => ctx.renderer.close());

test('a bad example is a regression case: its guard rule must catch it, and keeps catching it', async () => {
  const slash = '/elements/1';
  const original = structuredClone(await run('get_composition', { name: 'teaser-slash' }));
  // the field at native size: 12 px text, unreadable at 1080p
  await patchJson(run, { name: 'teaser-slash', patch: [{ op: 'replace', path: `${slash}/elements/1/props/scale`, value: 1 }] });
  const e = await run('mark_example', {
    composition: 'teaser-slash',
    scope: 'frame',
    t: 3.5,
    region: { x: 560, y: 380, w: 800, h: 200 },
    layers: ['field'],
    verdict: 'bad',
    note: '输入框文字太小，720p 下读不清',
  });
  assert.ok(fs.existsSync(path.join(ctx.project.dir, e.still)), 'the judged frame is kept next to the example');
  const wrong = await run('guard_example', { id: e.id, rule: 'layout/collision' });
  assert.equal(wrong.caught, false);
  assert.equal((await run('get_example', { id: e.id })).guard, undefined, 'a rule that does not catch it is not saved');
  const right = await run('guard_example', { id: e.id, rule: 'text/too-small', how: 'every run of text renders at 24 px or more at 1080p' });
  assert.equal(right.caught, true);
  assert.equal((await run('get_example', { id: e.id })).guard.rule, 'text/too-small');
  await run('put_composition', { name: 'teaser-slash', composition: original });
  const r = await run('check_examples', {});
  assert.equal(r.verdict, 'pass');
  assert.deepEqual(
    r.guarded.map((g: any) => [g.id, g.caught]),
    [[e.id, true]],
  );
  assert.ok(!(await run('list_compositions', {})).some((c: any) => c.name.startsWith('zz-example-')), 'the regression document is removed');
});

test('a mark on a stretch keeps it as a clip and a strip, good or bad; removing the mark removes them', async () => {
  const { clipsSettled } = await import('../ops/registry.ts');
  const e = await run('mark_example', { composition: 'teaser', scope: 'scene', scene: 'team', verdict: 'good', note: '三张卡片的节奏' });
  const f = await run('mark_example', { composition: 'teaser', scope: 'frame', t: 1, verdict: 'bad', note: '一帧' });
  await clipsSettled();
  const got = await run('get_example', { id: e.id });
  assert.equal(got.clip, `library/examples/${e.id}.mp4`);
  assert.equal(probe(got.clip).frames, 80);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, got.strip)));
  assert.equal((await run('get_example', { id: f.id })).clip, undefined); // a single frame has its still
  await run('remove_example', { id: e.id });
  for (const x of [got.clip, got.strip, got.still]) assert.ok(!fs.existsSync(path.join(ctx.project.dir, x)));
});

test('a video layer shows its clip frame by frame, and sounds are mixed under the picture', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  // a 2 s clip whose frames count up in brightness, and a tone
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=320x180:r=30:d=2',
    '-vf',
    "geq=lum='min(255,N*4)':cb=128:cr=128",
    path.join(media, 'ramp.mp4'),
  ]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', path.join(media, 'tone.wav')]);
  const doc = {
    version: 1,
    meta: { width: 320, height: 180, fps: 30, theme: 'light', sounds: [{ src: 'media/tone.wav', at: 0.2, fadeIn: 0.1, volume: 0.5 }] },
    scenes: [{ id: 'a', start: 0, end: 1, layers: [{ id: 'clip', type: 'video', props: { src: '/media/ramp.mp4', in: 0.5, x: 160, y: 90, w: 320, h: 180 } }] }],
  };
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'footage.json'), JSON.stringify(doc));
  const luma = (file: string, n: number) => {
    const out = path.join(ctx.project.dir, 'out', `luma-${n}.gray`);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      file,
      '-vf',
      `select=eq(n\\,${n}),scale=1:1`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      out,
    ]);
    return fs.readFileSync(out)[0];
  };
  const clip = (n: number) => luma(path.join(media, 'ramp.mp4'), n);
  const shown = (n: number) => luma(path.join(ctx.project.dir, 'out', 'footage.mp4'), n);
  await run('render', { composition: 'footage' });
  // frame 0 shows the clip's frame 15 (in: 0.5 s), frame 20 its frame 35: brightness follows the clip
  for (const [n, k] of [
    [0, 15],
    [20, 35],
  ])
    assert.ok(Math.abs(shown(n) - clip(k)) < 6, `frame ${n} shows luma ${shown(n)}, the clip's frame ${k} is ${clip(k)}`);
  const streams = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, 'out', 'footage.mp4'),
  ]).toString();
  assert.match(streams, /audio/);
});

// A stroke drawn from nothing (draw 0) shows nothing: with fill "none" it must not leave the round cap's dot.

test('a path at draw 0 shows no dot, even with fill none', async () => {
  const doc = {
    version: 1,
    meta: { width: 200, height: 200, fps: 30, theme: 'light', background: '#ffffff' },
    scenes: [
      {
        id: 'a',
        start: 0,
        end: 1,
        background: '#ffffff',
        layers: [
          {
            id: 'tick',
            type: 'shape',
            props: { x: 100, y: 100, w: 120, h: 120, d: 'M20 60 L50 90 L100 30', fill: 'none', stroke: '#000000', strokeWidth: 24, draw: 0 },
          },
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'dot.json'), JSON.stringify(doc));
  const [s] = await run('still', { composition: 'dot', t: [0.5] });
  const px = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ctx.project.dir, s.file), '-vf', 'format=gray', '-f', 'rawvideo', '-']);
  assert.ok(Math.min(...px) > 200, `the darkest pixel is ${Math.min(...px)}: the undrawn stroke left a mark`);
});

test('a sound that ends before the video does not cut the video short', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', path.join(media, 'blip.wav')]);
  const doc = {
    version: 1,
    meta: { width: 320, height: 180, fps: 30, theme: 'light', sounds: [{ src: 'media/blip.wav', at: 0 }] },
    scenes: [{ id: 'a', start: 0, end: 2, layers: [{ id: 'r', type: 'rect', props: { x: 160, y: 90, w: 100, h: 100, fill: '#888' } }] }],
  };
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'short-sound.json'), JSON.stringify(doc));
  await run('render', { composition: 'short-sound' });
  const v = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v',
    '-show_entries',
    'stream=duration',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, 'out', 'short-sound.mp4'),
  ]).toString();
  assert.ok(Math.abs(parseFloat(v) - 2) < 0.1, `the video runs ${v} s, the composition 2 s`);
});

// A render takes its frames from a begin-frame grabber. Where that browser stops answering (on Windows it never
// answered its first beginFrame in single-process mode), opening one must fail in bounded time, so the render falls
// back to screenshots instead of hanging.

test('a frame grabber opens and paints a frame on this platform', { timeout: 120000 }, async (t) => {
  const { openGrabber } = await import('../ops/frame-grab.ts');
  const { createStageHandler, listen } = await import('../ops/stage-server.ts');
  const server = await listen(createStageHandler(ctx.project), 0);
  const port = (server.address() as { port: number }).port;
  try {
    const g = await openGrabber(`http://127.0.0.1:${port}/runtime/stage.html?composition=teaser`, 1920, 1080).catch((e: Error) => {
      // Chromium has no begin-frame control on macOS; render.ts then takes screenshots instead, which other tests cover
      if (/BeginFrameControl is not supported/.test(e.message)) return null;
      throw e;
    });
    if (!g) return t.skip('Chromium has no begin-frame control on this platform; renders fall back to screenshots');
    try {
      const jpeg = await g.frame(60, 80);
      assert.equal(jpeg[0], 0xff);
      assert.equal(jpeg[1], 0xd8);
    } finally {
      await g.close();
    }
  } finally {
    server.close();
  }
});

test('a code rule reads the painted frames: the brand colour must cover a share of each one', async () => {
  // what share of the middle frame of each scene is close to the primary colour (pixels, both themes)
  const code = `export default {
  description: '品牌主色在每个画面里至少占 5%',
  frames: true,
  themes: ['light', 'dark'],
  check({ frames, doc, color }) {
    const out = [];
    for (const f of frames) {
      const brand = doc.tokens['md.sys.color.primary'];
      const hex = f.theme === 'dark' && brand.dark ? brand.dark : brand.value;
      let near = 0, n = 0;
      for (let y = 0; y < doc.meta.height; y += 24)
        for (let x = 0; x < doc.meta.width; x += 24) {
          const [r, g, b] = f.at(x, y);
          const h = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
          n++;
          if (color.deltaE(h, hex) < 8) near++;
        }
      if (near / n < 0.05) out.push({ layer: f.group, t: f.t, message: f.group + ' (' + f.theme + '): primary covers ' + Math.round((near / n) * 100) + '%' });
    }
    return out;
  },
};
`;
  fs.mkdirSync(path.join(ctx.project.dir, 'lint'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'lint', 'brand-share.ts'), code);
  const put = await run('check_lint_rule', { id: 'brand-share', render: true });
  const hit = (put.found.teaser as any[]).map((x) => x.layer);
  // the end card is painted in the primary colour, the opening on a plain surface
  assert.ok(hit.includes('intro') && !hit.includes('endcard'));
  // without rendering, a rule that reads pixels waits for a full lint
  assert.ok(!(await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'project/brand-share'));
  await run('delete_lint_rule', { id: 'brand-share' });
});

test('a stage page kept between calls paints, after an edit, what a fresh page paints', async () => {
  const fresh = createContext(ctx.project.dir);
  const [a] = (await registry.run('still', { composition: 'teaser', t: [3.2], theme: 'dark' }, fresh)) as any;
  const want = fs.readFileSync(path.join(ctx.project.dir, a.file));
  await fresh.renderer.close();
  const title = ctx.project.get('compositions', 'teaser').meta?.title;
  await run('still', { composition: 'teaser', t: [6], theme: 'dark' });
  await patchJson(run, { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'changed' }] });
  await run('layers_at', { composition: 'teaser', t: 1 });
  await patchJson(run, { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: title }] });
  const [b] = await run('still', { composition: 'teaser', t: [3.2], theme: 'dark' });
  assert.ok(ctx.renderer.keptPages > 0, 'a page is kept for the next call');
  assert.ok(want.equals(fs.readFileSync(path.join(ctx.project.dir, b.file))), 'the same pixels as a fresh page');
});
