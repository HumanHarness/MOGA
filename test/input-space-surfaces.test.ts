// One frame of media read in a space of the project's colour configuration (docs/decisions/colour.md#input-space),
// drawn by every surface that shows it: the engine's export (export_frame), the stills that thumbnails, covers, `look`
// and placeholders are drawn from (ops/media-read.ts stillOf), and a reference video's frame (reference_frame). Each
// draws the file through the config's own conversion once, so they agree within the 37-point table the stills read
// and the 8-bit and 4:2:0 video rounding. A camera space (rolled off in SDR), a texture's space (not) and a built-in
// camera are checked; a video is read at a time, as its stills, filmstrips and reference frames are (ffmpeg -ss).
// Needs moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU) and ffmpeg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { REPO, tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { lookOf } from '../ops/input-look.ts';
import { referenceFrame } from '../ops/references.ts';
import { stillOf } from '../ops/media-read.ts';

const real = process.env.MOGA_GPU ?? path.join(REPO, 'engine/target/release/moga-gpu');
const skip = !fs.existsSync(real) && 'moga-gpu is not built';
const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
type Ctx = ReturnType<typeof createContext>;
const run = (ctx: Ctx, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

const W = 128,
  H = 64;
/** Codes across the frame: a grey ramp on top, a red, green and blue ramp below, each band 16 rows. */
function codes(): PNG {
  const png = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = Math.round((x / (W - 1)) * 255);
      const band = Math.floor(y / 16);
      const rgb = band === 0 ? [v, v, v] : [band === 1 ? v : 40, band === 2 ? v : 40, band === 3 ? v : 40];
      png.data.set([...rgb, 255], (y * W + x) * 4);
    }
  return png;
}
/** Where each surface is read: the middle of each band, every 8th column away from the ends. */
const POINTS = [8, 24, 40, 56].flatMap((y) => Array.from({ length: 14 }, (_, k) => [8 + 8 * k, y] as const));

async function project(): Promise<Ctx> {
  const dir = tmpProject();
  const media = path.join(dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  fs.writeFileSync(path.join(media, 'codes.png'), PNG.sync.write(codes()));
  // the same codes as a video, nearly lossless (chroma at the lowest qp), so only the Y′CbCr matrix's and 4:2:0's
  // rounding comes between: the bands are 16 rows, so chroma upsampling around a point reads its own band only. High
  // profile 4:2:0, which every platform's decoder reads at any size: VideoToolbox fails on H.264 of other profiles
  // (4:4:4, 4:2:2, lossless) 48 pixels high or less, as this clip once was, and ffmpeg would decode it instead
  const v = spawnSync(ffmpeg(), [
    '-v',
    'error',
    '-y',
    '-loop',
    '1',
    '-i',
    path.join(media, 'codes.png'),
    '-t',
    '1',
    '-r',
    '25',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-qp',
    '1',
    '-x264-params',
    'chroma-qp-offset=-12:no-deblock=1',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    'scale=out_color_matrix=bt709:out_range=tv',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    path.join(media, 'codes.mp4'),
  ]);
  assert.equal(v.status, 0, v.stderr?.toString());
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  for (const [name, src, tag] of [
    ['picture', 'media/codes.png', 'Image'],
    ['clip', 'media/codes.mp4', 'Video'],
  ] as const)
    fs.writeFileSync(
      path.join(dir, 'compositions', `${name}.tsx`),
      `export default (<Composition id="${name}" width={${W}} height={${H}} fps={25} duration={0.2} background="#000000"><${tag} id="m" src="${src}" x={${W / 2}} y={${H / 2}} w={${W}} h={${H}} /></Composition>);\n`,
    );
  const ctx = createContext(dir);
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  return ctx;
}

const read = (b: Buffer) => PNG.sync.read(b);
const px = (p: PNG, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];
/** The largest difference over the points, in codes, with where it is. */
function apart(a: PNG, b: PNG): { worst: number; at: string } {
  let worst = 0,
    at = '';
  for (const [x, y] of POINTS) {
    const p = px(a, x, y),
      q = px(b, x, y);
    const d = Math.max(...p.map((v, k) => Math.abs(v - q[k]!)));
    if (d > worst) [worst, at] = [d, `(${x}, ${y}): ${p.join(',')} against ${q.join(',')}`];
  }
  return { worst, at };
}

for (const colour of ['ocio:Camera Log', 'ocio:sRGB Encoded', 'slog3-sgamut3'])
  test(`media read in ${colour} draws the same in the export, its stills and a reference frame`, { skip }, async () => {
    const ctx = await project();
    const dir = ctx.project.dir;
    for (const f of ['media/codes.png', 'media/codes.mp4']) await run(ctx, 'interpret_media', { media: f, colour });
    const look = (await lookOf(dir, colour))!;
    assert.ok(look, 'the config reads it');
    const seen: Record<string, number> = {};

    // a picture: the engine's frame against the still every picture surface is drawn from
    await run(ctx, 'export_frame', {
      composition: 'picture',
      out: 'out/picture.png',
    });
    const engine = read(fs.readFileSync(path.join(dir, 'out/picture.png')));
    const still = read(Buffer.from(await stillOf({ file: path.join(dir, 'media/codes.png') }, { format: 'png', look })));
    let d = apart(engine, still);
    seen['picture: export / still'] = d.worst;
    assert.ok(d.worst <= 3, `picture export against its still ${d.at}`);
    // and a camera's is not the file's own colours: the conversion happened
    if (look.camera) assert.ok(apart(engine, codes()).worst > 8, 'the export is the space read, not the codes');

    // a video: the engine's frame, its still, and the reference frame a mark is judged on
    await run(ctx, 'export_frame', {
      composition: 'clip',
      out: 'out/clip.png',
    });
    const videoEngine = read(fs.readFileSync(path.join(dir, 'out/clip.png')));
    const videoStill = read(Buffer.from(await stillOf({ file: path.join(dir, 'media/codes.mp4') }, { at: 0.1, format: 'png', look })));
    const ref = read(fs.readFileSync(await referenceFrame(dir, 'media/codes.mp4', 0.1, path.join(dir, 'out/ref.png'))));
    d = apart(videoEngine, videoStill);
    seen['video: export / still'] = d.worst;
    assert.ok(d.worst <= 4, `video export against its still ${d.at}`);
    d = apart(videoStill, ref);
    seen['video: still / reference frame'] = d.worst;
    assert.ok(d.worst <= 1, `video still against its reference frame ${d.at}`);
    // the same codes as a picture: not for a camera, whose limited-range clip is read as codes, not expanded
    if (!look.camera) {
      d = apart(videoEngine, engine);
      seen['export: video / picture'] = d.worst;
      assert.ok(d.worst <= 4, `the same codes as a video and a picture ${d.at}`);
    }
    console.log(colour, JSON.stringify(seen));
    await ctx.renderer.close();
  });
