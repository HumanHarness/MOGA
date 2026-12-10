// Capture fresh references, then run every request through the serialized CPU interface.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import type { Page } from 'playwright';
import { launchChromium } from '../../../../ops/chromium.ts';
import { Renderer } from '../../../../ops/render.ts';
import { Project } from '../../../../ops/project.ts';
import type {} from '../../../../runtime/protocol.ts';
import type { CodeFrame } from '../../../../runtime/code.ts';
import { planFrame, type FramePlan, type Element } from './plan.ts';
import { compositionRevision, prepare } from './media.ts';
import { replay, plateFile } from './replay.ts';
import { expected, checkPlan, compare, expectedPicture, readTag } from './oracle.ts';

const here = import.meta.dirname;
const out = path.resolve(process.argv[2] ?? path.join(here, 'out'));
const canonical = path.join(here, 'reference');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-frame-plan-'));
const projectDir = path.join(temp, 'project');
const frames = [0, 1, 2, 3, 4, 5, 6, 7];
const shuffled = [5, 3, 4, 4, 0, 7, 1, 6, 2, 5];
const tolerance = { stageVsAuthored: 4, cpuVsStage: 3, repeatedStage: 0, renderVsStage: 2, codeAlpha: 0 };
const json = (name: string, value: unknown) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n');

async function codePlane(page: Page, p: FramePlan, e: Element & { type: 'code' }, base: string) {
  await page.setViewportSize({ width: e.w, height: e.h });
  await page.evaluate(
    async ({ fps, e, base }) => {
      const w = window as Window & { tracerCode?: CodeFrame };
      // This minimal host has no composition or video underneath the iframe.
      const moduleUrl = base + '/runtime/code.ts';
      const { CodeFrame } = await import(moduleUrl);
      w.tracerCode ??= new CodeFrame(document.body);
      await w.tracerCode!.show(
        e.html,
        { width: e.w, height: e.h, fps, seed: e.seed, drive: 'seek', theme: 'light', colors: {} },
        base + '/',
        (e.localFrame * 1000) / fps,
        e.params,
      );
      if (w.tracerCode!.errors.length) throw new Error(w.tracerCode!.errors.join('\n'));
    },
    { fps: p.fps, e, base },
  );
  const png = await page.screenshot({ omitBackground: true });
  // Transparent outside, half cover inside; independently derived from the authored motion.
  const plane = PNG.sync.read(png);
  const local = expected(p.frameIndex).localFrame!;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) {
      const alpha = x >= 8 + 4 * local && x < 24 + 4 * local && y >= 12 && y < 24 ? 128 : 0;
      assert.ok(Math.abs(plane.data[(y * e.w + x) * 4 + 3]! - alpha) <= tolerance.codeAlpha, 'isolated code alpha');
    }
  return png;
}

async function verify() {
  fs.cpSync(path.join(here, 'fixture'), projectDir, { recursive: true });
  const project = new Project(projectDir),
    target = { composition: 'cut' };
  const c = project.compiled(target);
  const { sources, revision } = prepare(projectDir, c);
  assert.notEqual(compositionRevision({ ...c, meta: { ...c.meta, background: '#333333' } }, sources), revision, 'edited composition revision');
  const plan = (n: number) => planFrame(c, sources, revision, n);
  for (const n of [-1, 0.5, c.frames, NaN]) assert.throws(() => plan(n), RangeError);
  const plans = frames.map(plan);
  assert.equal(c.frames, plans.length);
  fs.mkdirSync(path.join(out, 'page'), { recursive: true });
  fs.mkdirSync(path.join(out, 'code'), { recursive: true });
  const browser = await launchChromium({ headless: true, args: ['--disable-gpu', '--disable-webgl', '--disable-accelerated-video-decode'] });
  // Supply the same software-only browser to the normal still renderer. It owns the stage server.
  const renderer = new Renderer(project);
  renderer.browser = async () => browser;
  try {
    const base = await renderer.stage();
    const stage = await browser.newPage({ viewport: { width: c.meta.width, height: c.meta.height } });
    const errors: string[] = [];
    stage.on('pageerror', (e) => errors.push(e.message));
    // The production stage serves core and runtime. Supply the tracer module only to this test page.
    const planUrl = base + '/bench/native-render/moga/frame-plan/plan.ts';
    await stage.route(planUrl, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(fs.readFileSync(path.join(here, 'plan.ts'), 'utf8')) }),
    );
    await stage.goto(base + '/runtime/stage.html?composition=cut');
    await stage.evaluate(() => window.ready);
    const code = await browser.newPage();
    await code.route('**/plate.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style>' }),
    );
    await code.goto(base + '/plate.html');
    const stills = await renderer.stills(target, frames, { outDir: path.join(temp, 'render') });
    const results = [];
    for (const n of [...frames, ...shuffled]) {
      const p = plan(n);
      assert.deepEqual(p, plans[n]);
      checkPlan(p);
      const browserPlan = await stage.evaluate(
        async ({ sources, revision, n, planUrl }) => {
          const { planFrame } = await import(planUrl);
          return planFrame(window.MOGA.compiled, sources, revision, n);
        },
        { sources, revision, n, planUrl },
      );
      assert.deepEqual(browserPlan, p, 'page and Node timeline');
      await stage.evaluate((i) => window.renderFrameIndex(i), n);
      const ids = await stage
        .locator('[data-layer]')
        .evaluateAll((nodes) =>
          nodes
            .filter((e) => (e as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true }))
            .map((e) => (e as HTMLElement).dataset.layer),
        );
      assert.deepEqual(ids, expected(n).ids, 'visible stage elements in paint order');
      const bytes = await stage.screenshot({ omitBackground: true });
      const page = PNG.sync.read(bytes);
      const file = 'page/f' + n + '.png';
      const tag = readTag(page);
      assert.deepEqual(tag, { clip: expected(n).clip, sample: expected(n).sample });
      const seenSource = sources['media/' + tag.clip + '.mov']!;
      const stageVsAuthored = compare(page, expectedPicture(n), tolerance.stageVsAuthored, 'tagged picture frame ' + n);
      const renderVsStage = compare(PNG.sync.read(fs.readFileSync(stills[n]!.file)), page, tolerance.renderVsStage, 'renderer.stills frame ' + n);
      if (results.length < frames.length) fs.writeFileSync(path.join(out, file), bytes);
      else compare(page, PNG.sync.read(fs.readFileSync(path.join(out, file))), tolerance.repeatedStage, 'shuffled page frame ' + n);
      for (const e of p.elements)
        if (e.type === 'code') {
          const plate = await codePlane(code, p, e, base),
            f = path.join(out, plateFile(p, e));
          if (results.length >= frames.length) compare(PNG.sync.read(plate), PNG.sync.read(fs.readFileSync(f)), 0, 'repeated code plane');
          else fs.writeFileSync(f, plate);
        }
      const cpu = replay(JSON.parse(JSON.stringify(p)), projectDir, out);
      assert.deepEqual(readTag(cpu), tag);
      const cpuVsStage = compare(cpu, page, tolerance.cpuVsStage, 'CPU frame ' + n);
      results.push({
        frameIndex: n,
        tag,
        observedPts: seenSource.pts[tag.sample],
        timeBase: seenSource.timeBase,
        page: file,
        stageVsAuthored,
        renderVsStage,
        cpuVsStage,
      });
    }
    // Drive the preview's actual paused playhead backwards across the cut too. It can show a
    // decoded canvas or fall back to a still. Wait for its chosen surface and the Code reply.
    const scrubResults = [];
    for (const n of [7, 3, 4, 4]) {
      const clip = expected(n).clip;
      const still = clip === 'slow' ? n + 2 : n - 4 + 1;
      await stage.evaluate((t) => window.MOGA.scrub(t), n / c.meta.fps);
      const settled = await stage.waitForFunction(
        ({ clip, still }) => {
          const layer = document.querySelector('[data-layer="' + clip + '"]');
          const canvas = layer?.querySelector('canvas.footage') as HTMLCanvasElement | null;
          const img = layer?.querySelector('img');
          if (canvas?.checkVisibility() && Number(canvas.dataset.n) === still) return 'decoded';
          return img?.checkVisibility() && img.complete && img.naturalWidth && new URL(img.src).searchParams.get('n') === String(still) ? 'still' : false;
        },
        { clip, still },
        { timeout: 5000 },
      );
      const picture = PNG.sync.read(await stage.screenshot({ omitBackground: true }));
      assert.deepEqual(readTag(picture), { clip, sample: expected(n).sample });
      const delta = compare(picture, expectedPicture(n), tolerance.stageVsAuthored, 'scrub ' + n);
      scrubResults.push({ frameIndex: n, surface: await settled.jsonValue(), delta });
      await settled.dispose();
    }
    assert.deepEqual(errors, []);
    const codePlanes = plans.flatMap((p) =>
      p.elements.flatMap((e) => (e.type === 'code' ? [{ frameIndex: p.frameIndex, id: e.id, file: plateFile(p, e) }] : [])),
    );
    const manifest = { version: 1, revision, sources, frames: plans, codePlanes };
    json('plans.json', manifest);
    if (out !== canonical) {
      assert.deepEqual(manifest, JSON.parse(fs.readFileSync(path.join(canonical, 'plans.json'), 'utf8')), 'retained plan');
      for (const { file } of codePlanes)
        compare(
          PNG.sync.read(fs.readFileSync(path.join(out, file))),
          PNG.sync.read(fs.readFileSync(path.join(canonical, file))),
          tolerance.renderVsStage,
          'retained Code ' + file,
        );
      for (const n of frames)
        compare(
          PNG.sync.read(fs.readFileSync(path.join(out, 'page/f' + n + '.png'))),
          PNG.sync.read(fs.readFileSync(path.join(canonical, 'page/f' + n + '.png'))),
          tolerance.renderVsStage,
          'retained page ' + n,
        );
    }
    const version = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', cwd: here }).trim().split('\n')[0];
    json('checks.json', {
      build: version('git', ['rev-parse', 'HEAD']),
      node: process.version,
      browser: browser.version(),
      ffmpeg: version('ffmpeg', ['-version']),
      revision,
      tolerance,
      scrubResults,
      sequential: frames,
      shuffled,
      results,
    });
    console.log(`${results.length} frame requests passed; ${plans.length} page references; revision ${revision}\n${out}`);
  } finally {
    try {
      await renderer.close();
    } finally {
      await browser.close();
    }
  }
}
try {
  await verify();
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
