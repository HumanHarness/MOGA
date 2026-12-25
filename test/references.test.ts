// Reference videos: marked by stretch and part of the frame, kept in the library, found again by an agent. Needs ffmpeg.
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { MG } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createHandler } from '../server/http.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';
import { fpsLabel, rateArg } from '../core/rate.ts';

const video = (f: string, seconds = 3) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=320x180:rate=25:duration=${seconds}`, '-pix_fmt', 'yuv420p', f]);
  return f;
};
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
video(path.join(ctx.project.dir, 'media/ref.mp4'));
const linked = video(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-linked-')), 'elsewhere.mp4'), 2);

test('a stretch and a part of a reference are marked good, with who it is for', async () => {
  const [r] = await run('list_references', {});
  assert.deepEqual([r.path, r.width, r.height, r.fps, r.duration], ['media/ref.mp4', 320, 180, 25, 3]);
  const e = await run('mark_example', {
    scope: 'reference',
    reference: 'media/ref.mp4',
    from: 1,
    to: 2.2,
    region: { x: 20, y: 10, w: 100, h: 60 },
    verdict: 'good',
    note: '@agent 这里的色块切换节奏可以照着做',
  });
  assert.deepEqual(e.mentions, ['agent']);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, e.still)), 'the marked frame is kept, boxed');
  const again = await run('list_references', {});
  assert.deepEqual(again[0].good, [e.id]);
  assert.deepEqual(
    (await run('list_examples', { reference: 'media/ref.mp4' })).map((x: any) => [x.from, x.to, x.region.w]),
    [[1, 2.2, 100]],
  );
  const tl = await run('timeline', { reference: 'media/ref.mp4' });
  assert.equal(tl.tracks.length, 1);
  assert.equal(tl.examples[0].id, e.id);
  const f = await run('reference_frame', { example: e.id, crop: true });
  assert.equal(f.t, 1.6);
  const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(ctx.project.dir, f.file)])
    .toString()
    .trim()
    .split(',')
    .map(Number);
  assert.deepEqual([w, h], [100, 60]);
});

test('a mark outside the video is refused', async () => {
  await assert.rejects(run('mark_example', { scope: 'reference', reference: 'media/ref.mp4', t: 9, verdict: 'bad', note: 'x' }), /outside/);
  await assert.rejects(
    run('mark_example', { scope: 'reference', reference: 'media/ref.mp4', t: 1, region: { x: 300, y: 0, w: 100, h: 10 }, verdict: 'bad', note: 'x' }),
    /outside the 320×180/,
  );
  await assert.rejects(run('mark_example', { scope: 'reference', reference: '../x.mp4', t: 1, verdict: 'bad', note: 'x' }), /outside the project/);
});

test('a video elsewhere on disk is linked, not copied, and streams by range', async () => {
  const r = await run('link_reference', { path: linked });
  assert.equal(r.path, linked);
  assert.ok(!fs.readdirSync(path.join(ctx.project.dir, 'media')).includes('elsewhere.mp4'));
  assert.ok((await run('list_references', {})).some((x: any) => x.path === linked));
  const server = (await import('node:http')).createServer(createHandler(ctx.project, { registry, ctx }));
  await new Promise<void>((ok) => server.listen(0, ok));
  const port = (server.address() as { port: number }).port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/reference?path=${encodeURIComponent(linked)}`, { headers: { range: 'bytes=0-99' } });
    assert.equal(res.status, 206);
    assert.equal((await res.arrayBuffer()).byteLength, 100);
    const other = await fetch(`http://127.0.0.1:${port}/reference?path=${encodeURIComponent('/etc/hosts')}`);
    assert.equal(other.status, 403);
  } finally {
    server.close();
  }
});

// The stage decodes footage itself while it plays; it must land on the very frame the still for that moment shows.
// Each frame of these clips carries its own number in its colour, so a still names the frame it came from.
test('the footage index picks, for every still, the frame ffmpeg put in it', async () => {
  const { footageIndex, footageFrame, footageIndexAsync, footageFrameAsync } = await import('../ops/references.ts');
  const coded = (n: string) => `geq=lum='16+mod(${n},14)*16':cb='16+mod(floor(${n}/14),14)*16':cr=128`;
  for (const [rate, fps, bframes] of [
    [30, 30, 2],
    [24, 30, 2],
    [25, 30, 0],
    [60, 30, 3],
    [30, 60, 2],
    [29.97, 30, 2],
    // a frame exactly halfway between two stills (24 fps at 60: frame 49 is still 122.5), and the NTSC rates as fractions
    [24, 60, 2],
    [30000 / 1001, 29.97, 2],
    [24000 / 1001, 23.976, 2],
    [60000 / 1001, 29.97, 2],
    [24000 / 1001, 59.94, 2],
  ] as const) {
    const f = path.join(ctx.project.dir, `media/coded-${fpsLabel(rate)}-${fpsLabel(fps)}.mp4`);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `nullsrc=size=64x64:rate=${rateArg(rate)}:duration=2,format=yuv444p,${coded('N')}`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-bf',
      String(bframes),
      '-g',
      '12',
      // near-lossless, not -crf 0: lossless x264 drops B-frames, and the reordering is what this test is for
      '-qp',
      '1',
      f,
    ]);
    const src = path.relative(ctx.project.dir, f);
    const ix = footageIndex(ctx.project.dir, src, fps)!;
    assert.match(ix.codec, /^avc1\.[0-9a-f]{6}$/);
    assert.ok(ix.samples.some((s) => !s.k) && ix.samples[0].k);
    const shown = ix.samples.map((s) => s.t).sort((a, b) => a - b);
    const first = footageFrame(ctx.project.dir, src, fps, 0);
    const px = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      path.join(path.dirname(first), '%06d.jpg'),
      '-vf',
      // the stills are full-range JPEGs; say so, or newer ffmpeg (9.x) reads them back unsqueezed and every number is off
      'scale=1:1:flags=area:in_range=pc:out_range=tv,format=yuv444p',
      '-f',
      'rawvideo',
      '-',
    ]);
    // one pixel per still, planar: Y then Cb then Cr
    const got = Array.from({ length: px.length / 3 }, (_, k) => Math.round((px[3 * k] - 16) / 16) + 14 * Math.round((px[3 * k + 1] - 16) / 16));
    // frame numbers as presented (sample times sorted) against what each still shows
    assert.deepEqual(
      ix.frames.map((i) => Math.round(shown[i] * rate)),
      got,
      `${rate} fps clip at ${fps}`,
    );
    // made a stretch at a time as they are asked for, out of order, the stills are the same ones
    const copy = src.replace('.mp4', '-asked.mp4');
    fs.copyFileSync(f, path.join(ctx.project.dir, copy));
    const whole = fs.readdirSync(path.dirname(first)).filter((x) => x.endsWith('.jpg'));
    assert.deepEqual(await footageIndexAsync(ctx.project.dir, copy, fps), JSON.parse(JSON.stringify(ix)));
    for (const n of [whole.length - 1, 37, 0, 12, whole.length + 5, 59, 1]) {
      const asked = await footageFrameAsync(ctx.project.dir, copy, fps, n);
      const want = path.join(path.dirname(first), whole[Math.min(n, whole.length - 1)]);
      assert.ok(fs.readFileSync(asked).equals(fs.readFileSync(want)), `${rate} fps clip at ${fps}, still ${n}`);
    }
  }
});

test('a clip is ready to play and show before any still is made, and the async index matches the sync one', async () => {
  const { footageIndex, footageIndexAsync } = await import('../ops/references.ts');
  const f = path.join(ctx.project.dir, 'media/long.mp4');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=30:duration=12',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    f,
  ]);
  const server = await listen(createStageHandler(ctx.project), 0);
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const index = await fetch(`${at}/footage?src=media%2Flong.mp4&fps=30&index`).then((r) => r.json());
    // the index comes from the clip's packets: not one still is made for it
    const stills = () => fs.readdirSync(path.join(ctx.project.dir, 'out/footage')).filter((d) => d.startsWith('long.mp4-') && !d.endsWith('.json'));
    assert.deepEqual(stills(), []);
    // a frame in the middle is made with the stretch around it, not the whole clip
    const still = await fetch(`${at}/footage?src=media%2Flong.mp4&fps=30&n=200`);
    assert.equal(still.status, 200);
    assert.equal(still.headers.get('content-type'), 'image/jpeg');
    const [made] = stills();
    const jpgs = () => fs.readdirSync(path.join(ctx.project.dir, 'out/footage', made)).filter((x) => x.endsWith('.jpg'));
    assert.ok(jpgs().length <= 60 && jpgs().includes('000201.jpg'), `${jpgs().length} stills`);
    assert.deepEqual(index, JSON.parse(JSON.stringify(footageIndex(ctx.project.dir, 'media/long.mp4', 30))));
    assert.deepEqual(await footageIndexAsync(ctx.project.dir, 'media/long.mp4', 30), footageIndex(ctx.project.dir, 'media/long.mp4', 30));
  } finally {
    server.close();
  }
});

// import_file with a video on this computer (a file dropped on the Studio); here, not in import.test.ts, as it needs ffmpeg
test('a video on disk is used where it is: linked, not copied, played from there, and found again when it moves', async () => {
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-footage-'));
  const src = path.join(away, 'podcast.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=30:duration=2', '-pix_fmt', 'yuv420p', src]);
  const v = await run('import_file', { path: src });
  assert.deepEqual(v, {
    kind: 'video',
    name: 'podcast.mp4',
    path: src,
    id: 'podcast',
    src: path.relative(ctx.project.dir, src),
    describe: 'not described yet: when you first look at it, say what it shows with describe media:podcast',
  });
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'media', 'podcast.mp4')), 'not copied');
  assert.ok((await run('list_references', {})).some((r: any) => r.path === src && r.duration === 2));
  // a layer names it by its absolute path; the stage server gives its frames, and nothing outside the links
  await run('put_composition', {
    name: 'cut',
    composition: {
      meta: { width: 160, height: 90, fps: 30 },
      scenes: [{ id: 's', start: 0, end: 2, layers: [{ id: 'v', type: 'video', props: { src, x: 80, y: 45, w: 160, h: 90 } }] }],
    },
  });
  await run('put_composition', {
    name: 'film',
    tsx: `export default (<Composition id="film" width={160} height={90} fps={30} duration={2}><Video id="v" src="${v.src}" w={160} h={90} /></Composition>);`,
  });
  const server = await listen(createStageHandler(ctx.project), 0);
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/footage?fps=30&src=`;
  try {
    assert.equal((await fetch(at + encodeURIComponent(src) + '&n=10')).headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(at + encodeURIComponent(path.join(away, 'other.mp4')) + '&n=0')).status, 403);
  } finally {
    server.close();
  }
  // moved: the project says which video is gone and where it was used, and follows it to where it is now
  const moved = path.join(away, 'moved.mp4');
  fs.renameSync(src, moved);
  assert.deepEqual(await run('missing_references', {}), [{ path: src, name: 'podcast.mp4', compositions: ['cut', 'film'] }]);
  assert.equal((await run('relink_reference', { from: src, to: moved })).path, moved);
  assert.deepEqual(await run('missing_references', {}), []);
  // the layer names it by its id, which now leads to where it is
  assert.equal(MG.docLayers(ctx.project.get('compositions', 'cut'))[0].layer.props!.src, 'media:podcast');
  assert.equal(MG.docLayers(ctx.project.stageDoc('cut'))[0].layer.props!.src, moved);
  // a film in TSX names it by its path, written again
  assert.match(
    fs.readFileSync(path.join(ctx.project.dir, 'compositions/film.tsx'), 'utf8'),
    new RegExp(`src="${path.relative(ctx.project.dir, moved).split(path.sep).join('/')}"`),
  );
  // copy=true still copies a video into the project
  assert.equal((await run('import_file', { path: moved, copy: true })).path, 'media/moved.mp4');
});

// The stills keep to a disk budget (ops/footage-cache.ts): a clip's stills that went for want of room, while another
// clip was being played, are made again the next time a frame of it is asked for.
test("a clip's stills swept for the disk budget are made again when asked for", async () => {
  const { footageFrameAsync } = await import('../ops/references.ts');
  const { sweep } = await import('../ops/footage-cache.ts');
  for (const n of ['a', 'b'])
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x64:rate=30:duration=2',
      '-pix_fmt',
      'yuv420p',
      path.join(ctx.project.dir, `media/swept-${n}.mp4`),
    ]);
  const a = await footageFrameAsync(ctx.project.dir, 'media/swept-a.mp4', 30, 10);
  const b = await footageFrameAsync(ctx.project.dir, 'media/swept-b.mp4', 30, 10);
  // an hour on, with a budget of one byte: both go (neither asked for since)
  const gone = sweep(path.dirname(path.dirname(a)), Date.now() + 3_600_000, 1);
  assert.ok(gone.includes(path.dirname(a)) && gone.includes(path.dirname(b)), gone.join(', '));
  assert.equal(fs.existsSync(a), false);
  assert.equal(await footageFrameAsync(ctx.project.dir, 'media/swept-a.mp4', 30, 10), a);
  assert.ok(fs.statSync(a).size > 0, 'made again');
});

test('a clip taller than 720p plays from a 720p proxy with its own frames; stills and renders read the clip', async () => {
  const { footageIndexAsync, footageFrameAsync } = await import('../ops/references.ts');
  const { makeProxy, readyProxy } = await import('../ops/proxy.ts');
  const src = 'media/tall.mp4';
  const f = path.join(ctx.project.dir, src);
  // B-frames and a key frame every 250 frames, as a camera's clip
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:rate=30:duration=4',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-bf',
    '2',
    '-pix_fmt',
    'yuv420p',
    f,
  ]);
  video(path.join(ctx.project.dir, 'media/small.mp4'), 1);
  const server = await listen(createStageHandler(ctx.project), 0);
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const index = (s: string, proxy = true) => fetch(`${at}/footage?src=${encodeURIComponent(s)}&fps=30&index${proxy ? '&proxy' : ''}`).then((r) => r.json());
  try {
    const own = await footageIndexAsync(ctx.project.dir, src, 30);
    // no proxy yet: the clip's own, and one is started for the next time
    assert.deepEqual(await index(src), JSON.parse(JSON.stringify(own)));
    const file = await makeProxy(ctx.project.dir, src);
    assert.ok(file && readyProxy(ctx.project.dir, src) === file);
    const probe = JSON.parse(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=height,has_b_frames:packet=pts_time,flags',
        '-of',
        'json',
        file,
      ]).toString(),
    );
    assert.equal(probe.streams[0].height, 720);
    assert.equal(probe.streams[0].has_b_frames, 0);
    const keys = probe.packets.filter((p: any) => p.flags.startsWith('K')).map((p: any) => Number(p.pts_time));
    assert.ok(
      keys.every((t: number, i: number) => i === 0 || t - keys[i - 1] <= 0.5 + 1e-6),
      `key frames at ${keys.join(', ')}`,
    );
    // the proxy's samples, the clip's stills-to-frames map: the stage shows the frame a render shows
    const ix = await index(src);
    assert.equal(ix.proxy, true);
    assert.equal(ix.height, 720);
    assert.equal(ix.samples.length, own!.samples.length);
    const timing = await fetch(at + '/footage?src=' + encodeURIComponent(src) + '&proxy&timing').then((r) => r.json());
    assert.equal(timing.times.length, own!.samples.length);
    assert.equal(timing.times[30], 1);
    assert.equal(timing.end, 4);
    assert.deepEqual(ix.frames, own!.frames);
    const bytes = await fetch(`${at}/footage?src=${encodeURIComponent(src)}&fps=30&bytes&proxy`, { headers: { range: 'bytes=0-99' } });
    assert.equal(bytes.status, 206);
    assert.equal(bytes.headers.get('content-range'), `bytes 0-99/${fs.statSync(file!).size}`);
    // without &proxy (a render, the compare), the clip itself
    assert.deepEqual(await index(src, false), JSON.parse(JSON.stringify(own)));
    const still = await footageFrameAsync(ctx.project.dir, src, 30, 10);
    assert.ok(!still.includes('.proxy'), still);
    const w = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', still]).toString().trim();
    assert.equal(w, '1920');
    // a clip within 720p plays itself and gets no proxy
    assert.equal((await index('media/small.mp4')).proxy, undefined);
    assert.equal(readyProxy(ctx.project.dir, 'media/small.mp4'), null);
    assert.equal((await fetch(`${at}/footage?src=media%2Fsmall.mp4&fps=30&bytes&proxy`)).status, 404);
  } finally {
    server.close();
  }
});

test('import prepares a tall clip before the first preview, linked or copied', async () => {
  const { readyProxy } = await import('../ops/proxy.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-import-proxy-'));
  for (const copy of [false, true]) {
    const file = path.join(dir, copy ? 'copied.mp4' : 'linked.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=900x1500:rate=24:duration=0.5', '-c:v', 'libx264', file]);
    const { path: src } = await run('import_file', { path: file, copy });
    const until = Date.now() + 30000;
    while (!readyProxy(ctx.project.dir, src) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
    const proxy = readyProxy(ctx.project.dir, src);
    assert.ok(proxy, src);
    const { times, end, encoder } = JSON.parse(fs.readFileSync(path.join(path.dirname(proxy), 'done'), 'utf8'));
    assert.equal(times.length, 12);
    assert.equal(end, 0.5);
    assert.ok(encoder);
  }
});

test('a clip the stage cannot decode (ProRes) plays from its proxy instead of stills', async () => {
  const { makeProxy } = await import('../ops/proxy.ts');
  const { clipIndexAsync, clipProbe, referenceFile } = await import('../ops/references.ts');
  const src = 'media/master.mov';
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x180:rate=25:duration=2',
    '-c:v',
    'prores_ks',
    path.join(ctx.project.dir, src),
  ]);
  const server = await listen(createStageHandler(ctx.project), 0);
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const index = () => fetch(`${at}/footage?src=${encodeURIComponent(src)}&fps=25&index&proxy`).then((r) => r.json());
  try {
    // stills only: the page has no ProRes decoder
    assert.equal(await index(), null);
    assert.ok(await makeProxy(ctx.project.dir, src));
    const own = await clipIndexAsync(referenceFile(ctx.project.dir, src), clipProbe(ctx.project.dir, src), 25);
    const ix = await index();
    assert.equal(ix.proxy, true);
    assert.match(ix.codec, /^avc1\./);
    assert.deepEqual(ix.frames, own.frames);
  } finally {
    server.close();
  }
});

test('switching local preview copies keeps byte ranges on their own version and exports on the original', async (t) => {
  const dir = tmpProject();
  const own = { ...createContext(dir), surface: 'http' as const };
  t.after(() => own.renderer.close());
  const src = 'media/portrait.mp4';
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=900x1500:rate=24:duration=0.5', '-c:v', 'libx264', path.join(dir, src)]);
  const { readyProxy, playIndexAsync } = await import('../ops/proxy.ts');
  const op = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, own);
  await op('proxy_settings', { mode: 'proxy', size: 540 });
  const first = await op('create_proxy', { src });
  assert.equal((await op('jobs', { job: first.id, wait: true })).status, 'done');
  const low = await playIndexAsync(dir, src, 24);
  assert.equal(low?.width, 540);
  assert.ok(low?.variant);
  const bytes = readyProxy(dir, src, low.variant);
  assert.ok(bytes);
  await op('proxy_settings', { size: 720 });
  const second = await op('create_proxy', { src });
  assert.equal((await op('jobs', { job: second.id, wait: true })).status, 'done');
  const high = await playIndexAsync(dir, src, 24);
  assert.equal(high?.width, 720);
  assert.notEqual(high?.variant, low.variant);
  assert.deepEqual(high?.frames, low.frames);
  await op('proxy_settings', { mode: 'original' });
  assert.equal((await playIndexAsync(dir, src, 24))?.width, 900);
  assert.equal(readyProxy(dir, src), null);
  assert.equal(readyProxy(dir, src, low.variant), bytes);
  assert.equal(readyProxy(dir, src, '../bad'), null);
  assert.equal((await op('jobs', {})).length, 2);
});
