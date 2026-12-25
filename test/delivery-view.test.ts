// Frames written through a display and view (docs/decisions/colour.md#views): render and export_frame draw the
// project's delivery view once on the finished frame, the preview its monitor view through the engine protocol's
// `view`, the pixels match MOGA's CPU evaluation of the same view (itself
// checked against OpenColorIO, test/colour-views.test.ts), and changing this computer's monitor view never changes them.
// Needs moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU) and ffmpeg for the film.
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
import { Effect } from 'effect';
import { sessionStills } from '../ops/engine-session.ts';
import { previewView } from '../ops/colour-views.ts';

const real = process.env.MOGA_GPU ?? path.join(REPO, 'engine/target/release/moga-gpu');
const skip = !fs.existsSync(real) && 'moga-gpu is not built';
const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
type Ctx = ReturnType<typeof createContext>;
const run = (ctx: Ctx, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

// flat patches (x and y their top left corners; a Rect is placed by its middle), each big enough that 4:2:0 chroma is flat at its middle: a saturated orange and green, a neutral UI
// white and grey, and a half-transparent orange that shows the ground (or nothing, without it) through it
const PATCHES = [
  { id: 'orange', x: 0, y: 0, hex: '#ff8050' },
  { id: 'green', x: 80, y: 0, hex: '#20c070' },
  { id: 'white', x: 160, y: 0, hex: '#ffffff' },
  { id: 'grey', x: 240, y: 0, hex: '#808080' },
] as const;
const source = `export default (
  <Composition id="film" width={320} height={160} fps={30} duration={0.2} background="#000000">
${PATCHES.map((p) => `    <Rect id="${p.id}" x={${p.x + 40}} y={${p.y + 40}} w={80} h={80} fill="${p.hex}" />`).join('\n')}
    <Rect id="half" x={40} y={120} w={80} h={80} fill="#ff8050" opacity={0.5} />
  </Composition>
);
`;

async function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), source);
  const ctx = createContext(dir);
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  return ctx;
}

const srgbDecode = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** A hex colour as the engine takes it in: sRGB decoded to linear BT.709, then into the working space. */
function working(ctx: Ctx, hex: string): number[] {
  const m = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).colour.fromBt709 as number[][];
  const lin = [1, 3, 5].map((k) => srgbDecode(parseInt(hex.slice(k, k + 2), 16) / 255));
  return m.map((row) => row.reduce((s, v, c) => s + v * lin[c]!, 0));
}
/** The 8-bit codes the CPU's view gives each working colour (straight alpha). */
async function expected(ctx: Ctx, view: string, pixels: number[][]): Promise<number[][]> {
  const r = await run(ctx, 'convert_colour', { config: FIXTURE, from: 'ACEScg', display: 'sRGB', view, pixels });
  return (r.pixels as number[][]).map((p) => p.map((v, k) => (k < 3 ? Math.round(Math.min(1, Math.max(0, v)) * 255) : v)));
}
const at = (p: PNG, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
const near = (got: number[], want: number[], tol: number, what: string) =>
  want.forEach((w, k) => assert.ok(Math.abs(got[k]! - w) <= tol, `${what}: ${got.join(',')} against ${want.join(',')}`));

test('an exported frame is drawn through the delivery view once, as the CPU draws it, whatever the monitor view', { skip }, async () => {
  const ctx = await project();
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' });
  const want = await expected(
    ctx,
    'Film',
    PATCHES.map((p) => working(ctx, p.hex)),
  );
  const own = await run(ctx, 'export_frame', { composition: 'film', view: 'none', out: 'out/own.png' });
  assert.equal(own.view, undefined);
  const first = await run(ctx, 'export_frame', { composition: 'film', out: 'out/a.png' });
  assert.deepEqual(first.view, { display: 'sRGB', view: 'Film', chosen: 'project' });
  const png = PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, 'out/a.png')));
  PATCHES.forEach((p, k) => near(at(png, p.x + 40, p.y + 40).slice(0, 3), want[k]!, 1, `${p.id} through Film`));
  // a neutral UI white stays neutral through the view, and is not MOGA's own white
  const white = at(png, 200, 40);
  assert.ok(white[0] === white[1] && white[1] === white[2], `white stays neutral: ${white.join(',')}`);
  const ownPng = PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, 'out/own.png')));
  assert.notDeepEqual(at(ownPng, 40, 40), at(png, 40, 40), 'the view changes what MOGA’s own output writes');

  // changing only the monitor view (and bypassing it) leaves the exported bytes as they were
  for (const ask of [{ display: 'sRGB', view: 'Film (trilinear)' }, { bypass: true }, { display: 'sRGB', view: 'Raw' }]) {
    await run(ctx, 'set_monitor_view', ask);
    await run(ctx, 'export_frame', { composition: 'film', out: 'out/b.png' });
    assert.ok(fs.readFileSync(path.join(ctx.project.dir, 'out/b.png')).equals(fs.readFileSync(path.join(ctx.project.dir, 'out/a.png'))), JSON.stringify(ask));
  }
  // matching the monitor view writes through it, and says so
  await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Film (trilinear)' });
  const matched = await run(ctx, 'export_frame', { composition: 'film', view: 'monitor', out: 'out/m.png' });
  assert.deepEqual(matched.view, { display: 'sRGB', view: 'Film (trilinear)', chosen: 'monitor' });
  const trilinear = await expected(ctx, 'Film (trilinear)', [working(ctx, '#ff8050')]);
  near(at(PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, 'out/m.png'))), 40, 40).slice(0, 3), trilinear[0]!, 2, 'orange through Film (trilinear)');
  await ctx.renderer.close();
});

test('a transparent frame keeps its alpha, its colour drawn through the view unpremultiplied', { skip }, async () => {
  const ctx = await project();
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' });
  const r = await run(ctx, 'export_frame', { composition: 'film', transparent: true, out: 'out/t.png' });
  assert.equal(r.alpha, true);
  const png = PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, 'out/t.png')));
  const half = at(png, 40, 120);
  assert.ok(Math.abs(half[3]! - 128) <= 1, `half transparent: ${half.join(',')}`);
  const [want] = await expected(ctx, 'Film', [working(ctx, '#ff8050')]);
  near(half.slice(0, 3), want!, 2, 'the half-transparent orange, straight');
  assert.equal(at(png, 300, 120)[3], 0, 'nothing drawn stays transparent');
  await ctx.renderer.close();
});

test('a film is encoded with the view’s codes, decoded back as the CPU draws them', { skip }, async () => {
  const ctx = await project();
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' });
  const r = await run(ctx, 'render', { composition: 'film', out: 'out/film.mp4' });
  assert.deepEqual(r.view, { display: 'sRGB', view: 'Film', chosen: 'project' });
  const file = path.join(ctx.project.dir, 'out/film.mp4');
  // the first frame as full-range RGB, the file's own BT.709 matrix undone
  const d = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=in_range=tv:out_range=pc,format=rgb24', '-f', 'rawvideo', '-'], {
    maxBuffer: 1 << 24,
  });
  assert.equal(d.status, 0, d.stderr?.toString());
  const rgb = d.stdout;
  const px = (x: number, y: number) => [...rgb.subarray((y * 320 + x) * 3, (y * 320 + x) * 3 + 3)];
  const want = await expected(
    ctx,
    'Film',
    PATCHES.map((p) => working(ctx, p.hex)),
  );
  // 8-bit 4:2:0 through H.264 at CRF 18: a few codes either way
  PATCHES.forEach((p, k) => near(px(p.x + 40, p.y + 40), want[k]!, 4, `${p.id} decoded`));
  // an HDR encoding is refused for SDR code values, before anything is drawn
  await assert.rejects(run(ctx, 'render', { composition: 'film', out: 'out/pq.mp4', encode: { codec: 'h265', colour: 'pq' } }), /SDR code values/);
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'out/pq.mp4')), false);
  await ctx.renderer.close();
});

test('stills and covers are drawn through the delivery view, and a cover kept for one view is never shown for another', { skip }, async () => {
  const ctx = await project();
  const cover = async () => (await run(ctx, 'still', { composition: 'film', t: [0], cover: true }))[0].file as string;
  const own = await cover();
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' });
  const film = await cover();
  assert.notEqual(film, own, 'a delivery view keeps its covers apart from MOGA’s own output');
  const [want] = await expected(ctx, 'Film', [working(ctx, '#ff8050')]);
  near(at(PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, film))), 40, 40).slice(0, 3), want!, 1, 'the cover through Film');
  // this computer's monitor view is never a cover's
  await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Film (trilinear)' });
  assert.equal(await cover(), film);
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film (trilinear)' });
  const trilinear = await cover();
  assert.ok(![own, film].includes(trilinear), 'another delivery view, another cover');
  // a still asked for without a view is MOGA's own output, the same pixels as before any view was chosen
  const [plain] = await run(ctx, 'still', { composition: 'film', t: [0], view: 'none' });
  assert.ok(
    PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, plain.file))).data.equals(PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, own))).data),
  );
  await ctx.renderer.close();
});

test('the preview draws through this computer’s monitor view, found by the engine in the project’s config', { skip }, async () => {
  const ctx = await project();
  const dir = ctx.project.dir;
  // the view the preview starts on: the config's first active display's first active view
  assert.deepEqual(await previewView(ctx.project), { display: 'sRGB', view: 'Film' });
  await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Film (trilinear)' });
  const monitor = await previewView(ctx.project);
  assert.deepEqual(monitor, { display: 'sRGB', view: 'Film (trilinear)' });
  // drawn by the engine kept running, spoken to in the protocol the Studio's stage speaks (`view` after the config)
  const frame = async (view: { display: string; view: string } | null) => {
    const [s] = (await Effect.runPromise(
      sessionStills(dir, 'compositions/film.tsx', [0], {
        outDir: fs.mkdtempSync(path.join(dir, 'p-')),
        ...(view ? { view: { config: '', from: '', fingerprint: '', ...view } } : {}),
      }),
    ))!;
    return PNG.sync.read(fs.readFileSync(s!.file));
  };
  const png = await frame(monitor);
  const want = await expected(
    ctx,
    'Film (trilinear)',
    PATCHES.map((p) => working(ctx, p.hex)),
  );
  PATCHES.forEach((p, k) => near(at(png, p.x + 40, p.y + 40).slice(0, 3), want[k]!, 2, `${p.id} previewed through Film (trilinear)`));
  // bypassed: MOGA's own output, from the same engine
  await run(ctx, 'set_monitor_view', { bypass: true });
  assert.equal(await previewView(ctx.project), null);
  const own = await frame(null);
  const ownExport = await run(ctx, 'export_frame', { composition: 'film', view: 'none', out: 'out/own.png' });
  assert.ok(own.data.equals(PNG.sync.read(fs.readFileSync(path.join(dir, ownExport.out))).data), 'bypass is MOGA’s own output exactly');
  // a view the config lacks is refused, and the engine draws none after it
  await assert.rejects(
    Effect.runPromise(
      sessionStills(dir, 'compositions/film.tsx', [0], {
        outDir: fs.mkdtempSync(path.join(dir, 'p-')),
        view: { config: '', from: '', fingerprint: '', display: 'sRGB', view: 'Nope' },
      }),
    ),
    /Nope/,
  );
  assert.ok((await frame(null)).data.equals(own.data));
  await ctx.renderer.close();
});
