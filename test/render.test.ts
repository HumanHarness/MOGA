// Render tests, part 2: renders and previews (MCP images, ranges, compare, the frame cache, nested compositions, languages).
// They need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { REPO, jsonProject } from './helpers.ts';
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

test('MCP returns rendered frames as images', async () => {
  const dir = jsonProject();
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: process.env as Record<string, string>,
    }),
  );
  try {
    const result = await client.callTool({ name: 'look', arguments: { composition: 'teaser', t: [1] } });
    const content = result.content as { type: string; text?: string }[];
    assert.equal(content[1]?.type, 'image', content[0].text);
    assert.ok(fs.existsSync(path.join(dir, 'compositions/teaser.tsx')));
    assert.ok(fs.existsSync(path.join(dir, 'archive/json/assets/ctaButton.json')));
    assert.ok(!fs.existsSync(path.join(dir, 'assets/ctaButton.json')));
  } finally {
    await client.close();
  }
});

test('preview renders one nested composition small and fast, with a strip of frames', async () => {
  const p = await run('preview', { composition: 'teaser', element: 'team' });
  assert.deepEqual([p.fromFrame, p.toFrame, p.frames], [80, 160, 80]);
  assert.deepEqual(probe(p.video), { w: 960, h: 540, frames: 80 });
  assert.match(p.file, /strip\.png$/);
});

test('render of a range is frame-exact and full size', async () => {
  const r = await run('render', { composition: 'teaser', from: '4b', to: '100f' });
  assert.deepEqual(probe(r.out), { w: 1920, h: 1080, frames: 20 });
  // the answer says what the file holds, read back from it
  assert.deepEqual(
    { playable: r.check.playable, codec: r.check.codec, frames: r.check.frames, fps: r.check.fps },
    { playable: true, codec: 'h264', frames: 20, fps: 30 },
  );
  assert.match(r.check.see, /^look \{ media: "out\/teaser-f\d+-\d+\.mp4"/);
});

test('a scale that makes an odd size renders cut to even sizes (0.5 of 1350 is 675)', async () => {
  await run('put_composition', {
    name: 'portrait45',
    composition: {
      version: 2,
      meta: { width: 1080, height: 1350, fps: 10, duration: 0.5, theme: 'light' },
      elements: [{ id: 'box', type: 'shape', props: { x: 540, y: 675, w: 400, h: 400, fill: '#336699' } }],
    },
  });
  const r = await run('render', { composition: 'portrait45', scale: 0.5, quality: 'draft', out: 'out/portrait45-half.mp4' });
  assert.deepEqual([r.width, r.height], [540, 674]);
  assert.deepEqual(probe(r.out), { w: 540, h: 674, frames: 5 });
});

const standIn = { skip: process.platform === 'win32' && 'the stand-in ffmpeg is a script with a #! line' };
test('an encoder that stops fails the render at once with what it said, not after a 120 s wait', standIn, async () => {
  // Give the encoder a full-size frame immediately, even under load. The
  // deadline measures its refusal while the remaining frames are in flight.
  await run('render', { composition: 'teaser', from: 0, to: '1f', out: 'out/first-frame.mp4' });
  // an ffmpeg that answers -version, then refuses the frames as x264 refuses an odd size
  const bin = fs.mkdtempSync(path.join(ctx.project.dir, 'bin-'));
  fs.writeFileSync(
    path.join(bin, 'ffmpeg'),
    '#!/bin/sh\n[ "$1" = "-version" ] && echo "ffmpeg version test" && exit 0\necho "Error while opening encoder" >&2\nexit 1\n',
    { mode: 0o755 },
  );
  const PATH = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${PATH}`;
  const t0 = performance.now();
  try {
    await assert.rejects(
      run('render', { composition: 'teaser', from: 0, to: 2, out: 'out/refused.mp4' }),
      /ffmpeg stopped at frame \d+ of 60 \(exit 1\): Error while opening encoder/,
    );
  } finally {
    process.env.PATH = PATH;
  }
  assert.ok(performance.now() - t0 < 30_000, `failed after ${performance.now() - t0} ms`);
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'out/refused.mp4')));
});

// the colour of one pixel of a picture the project wrote
const pixel = (file: string, x: number, y: number) => [
  ...execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ctx.project.dir, file), '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']),
];
const shapes = (n: number, anim: unknown[]) =>
  Array.from({ length: n }, (_, k) => ({
    id: `s${k}`,
    type: 'component',
    props: {
      tag: 'm3e-shape',
      x: 13 + (k % 30) * 27,
      y: 13 + Math.floor(k / 30) * 27,
      w: 30,
      h: 30,
      rotate: (k % 4) * 22.5,
      attrs: { from: 'cookie-9', to: 'flower', width: 30, height: 30, color: '#204060' },
      'attr:morph': 1,
    },
    anim,
    allow: { overlap: 'a grid of shapes' },
  }));

test('a frame is the same whatever the page drew before it (no compositing layer keeps an earlier frame’s tiles)', async () => {
  // 1,200 shapes that close to nothing and open again, caught mid-breath
  const anim = [
    { prop: 'scale', to: 0, at: 0.5, dur: 0.4, ease: 'inCubic' },
    { prop: 'scale', to: 1, at: 1.2, dur: 0.4, ease: 'outCubic' },
    { prop: 'scale', to: 1.035, at: 2, dur: 1, ease: 'inOutSine' },
  ];
  const meta = { width: 810, height: 1080, fps: 10, duration: 3, theme: 'light', background: '#ffffff' };
  await run('put_composition', { name: 'breaths', composition: { version: 2, meta, elements: shapes(1200, anim) } });
  const frame = async (t: string[]) => {
    await run('clean', {});
    const out = (await run('still', { composition: 'breaths', t })) as { file: string }[];
    return fs.readFileSync(path.join(ctx.project.dir, out.at(-1)!.file));
  };
  const alone = await frame(['26f']);
  const afterClosed = await frame(['10f', '26f']);
  assert.ok(alone.equals(afterClosed), 'frame 26 drawn after frame 10 (every shape closed) differs from frame 26 drawn alone');
});

test('a component keyed with no resting value draws before its first keyframe, also in a group after a layer of the top level', async () => {
  const meta = { width: 400, height: 400, fps: 10, duration: 2, theme: 'light', background: '#ffffff' };
  const elements = [
    { id: 'ground', type: 'shape', props: { x: 40, y: 40, w: 40, h: 40, fill: '#c03030' } },
    {
      id: 'level',
      type: 'composition',
      elements: [
        {
          ...shapes(1, [{ prop: 'attr:rotation', to: 90, at: 1, dur: 0.5, ease: 'linear' }])[0],
          props: { tag: 'm3e-shape', x: 200, y: 200, w: 200, h: 200, attrs: { from: 'square', to: 'square', width: 200, height: 200, color: '#204060' } },
        },
      ],
    },
  ];
  await run('put_composition', { name: 'keyed', composition: { version: 2, meta, elements } });
  const [still] = (await run('still', { composition: 'keyed', t: [0.5] })) as { file: string }[];
  assert.deepEqual(pixel(still!.file, 200, 200), [0x20, 0x40, 0x60]);
  assert.deepEqual(pixel(still!.file, 40, 40), [0xc0, 0x30, 0x30]);
});

test('compare: a render matches its own composition; a shifted one is called late', async () => {
  // the teaser's opening rendered to footage stands in for the reference
  // (a render matching itself is the mark's compare below, which names the same footage)
  const r = await run('render', { composition: 'teaser', from: 0, to: 1.5 });
  // against footage 6 frames further on, the composition is 6 frames late
  const late = await run('compare', { composition: 'teaser', reference: r.out, t: 0, ref_t: 0.2, dur: 1.2 });
  assert.equal(late.lag, 6);
  assert.ok(late.findings.includes('the candidate is 6 frames (200 ms) late'));
  // a mark on the reference names the stretch and the circled part: compare takes it instead of times and fractions
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.copyFileSync(path.join(ctx.project.dir, r.out), path.join(ctx.project.dir, 'media', 'opening.mp4'));
  const mark = await run('mark_example', {
    verdict: 'good',
    scope: 'reference',
    reference: 'media/opening.mp4',
    from: 0.2,
    to: 1.2,
    region: { x: 480, y: 270, w: 960, h: 540 },
    note: 'this entrance is worth copying',
    still: false,
  });
  const byMark = await run('compare', { composition: 'teaser', example: mark.id });
  assert.deepEqual([byMark.ref_t, byMark.dur, byMark.region], [0.2, 1, [0.25, 0.25, 0.5, 0.5]]);
  assert.equal(byMark.lag, 0);
  assert.deepEqual(byMark.findings, []);
});

test('stills name frames, and seconds, frames and beats hit the same frame', async () => {
  const s = await run('still', { composition: 'teaser', t: [2.667, '80f', '4b'] });
  assert.deepEqual(
    s.map((x: any) => x.frame),
    [80, 80, 80],
  );
  assert.match(s[0].file, /f00080\.png$/);
});

test('the frame cache: a second preview renders nothing; editing one nested composition re-renders only its frames', async () => {
  const first = await run('preview', { composition: 'teaser', strip: 0 });
  assert.ok(first.rendered > 0);
  const again = await run('preview', { composition: 'teaser', strip: 0 });
  assert.equal(again.rendered, 0);
  assert.equal(again.cached, again.frames);
  await run('set_props', { composition: 'teaser', layer: 'url', props: { text: 'tobs.ai' } });
  const edited = await run('preview', { composition: 'teaser', strip: 0 });
  const endcard = await run('preview', { composition: 'teaser', element: 'endcard', strip: 0, video: false });
  assert.ok(edited.rendered > 0, 'the edited composition re-renders');
  assert.ok(edited.rendered <= endcard.frames + 15, `only endcard frames (and its transition) re-render, got ${edited.rendered}`);
  assert.equal((await run('preview', { composition: 'teaser', element: 'intro', strip: 0 })).rendered, 0);
});

test('a nested composition renders inside its layer, and an edit to it renders the outer frames again', async () => {
  await run('new_composition', { name: 'nest-card', format: 'vertical', duration: 1 });
  await patchJson(run, {
    name: 'nest-card',
    patch: [
      { op: 'add', path: '/meta/background', value: '{md.sys.color.primary}' },
      { op: 'add', path: '/elements/-', value: { id: 't', type: 'text', props: { text: '竖', x: 540, y: 960, fontSize: 200 } } },
    ],
  });
  await run('new_composition', { name: 'nest-film', format: '720p', duration: 1 });
  await run('nest_composition', { composition: 'nest-film', nested: 'nest-card', x: 640, y: 360, w: 360, h: 640, start: 0.5 });
  const page = await ctx.renderer.page({ composition: 'nest-film' });
  const at = (t: number) =>
    page.evaluate(async (x) => {
      await window.renderFrame(x);
      const inner = document.querySelector<HTMLElement>('[data-layer="nest-card"] .precomp')!;
      const b = inner.getBoundingClientRect();
      return {
        shown: inner.style.display !== 'none',
        w: Math.round(b.width),
        h: Math.round(b.height),
        groups: document.querySelectorAll('[data-group]').length,
      };
    }, t);
  // drawn at its own size, scaled into the box; a composition file shown in an element names no groups of its own on the outer stage
  assert.deepEqual(await at(0.2), { shown: true, w: 360, h: 640, groups: 0 });
  await page.close();
  const v = await run('render', { composition: 'nest-film' });
  assert.deepEqual(probe(v.out), { w: 1280, h: 720, frames: 30 });
  assert.equal((await run('render', { composition: 'nest-film' })).rendered, 0);
  await run('set_props', { composition: 'nest-card', layer: 't', props: { text: '横' } });
  assert.ok((await run('render', { composition: 'nest-film' })).rendered > 0, 'the nested edit renders the outer film again');
});

test('lang "all" renders one video per language, one nested composition only', async () => {
  const rs = await run('render', { composition: 'teaser', element: 'action', lang: 'all', workers: 2 });
  assert.deepEqual(
    rs.map((r: any) => [r.lang, r.out]),
    [
      ['zh', 'out/teaser-zh-f160-240.mp4'],
      ['en', 'out/teaser-en-f160-240.mp4'],
    ],
  );
  for (const r of rs) assert.equal(probe(r.out).frames, 80);
  await assert.rejects(run('render', { composition: 'teaser', lang: 'all', out: 'x.mp4' }), /one file/);
});
