// Verification (DP5): run the rules against a target and compare frames with goldens.
// Data rules come from core/lint.ts; render rules from runtime/inspect.ts, injected into a stage page
// so the stage itself never carries lint code.
import { missingMedia } from './media-missing.ts';
import { idsIn } from './media-ids.ts';
import fs from 'node:fs';
import path from 'node:path';
import { forComposition, lintDoc, pressAt, RULES, type Issue } from '../core/lint.ts';
import { runFlight } from '../core/flight-lint.ts';
import { checkRules, regressions } from '../core/taste-rules.ts';
import { translate } from '../core/i18n.ts';
import type { Compiled, Note } from '../core/types.ts';
import { layersOf, shots } from '../core/core.ts';
import type { Project, Target } from './project.ts';
import { contactSheet, type Renderer, type Still, type Theme } from './render.ts';
import '../runtime/protocol.ts';
import { notesOf } from './feedback.ts';
import { Library, regressionDoc, repeats, fingerprint, type Example } from './library.ts';
import { runCodeRules } from './code-rules.ts';
import { relPath } from './rel.ts';
import { buildError } from './components.ts';
import { goldenPath, readGolden, writeGolden } from './golden.ts';

// What verification needs from the caller (a subset of the operation context, which lives a level up).
export type VerifyContext = { project: Project; renderer: Renderer; outDir: string; signal?: AbortSignal };
export type Pick1 = { composition?: string; asset?: string; lang?: string };
export type CheckResult = { target: Target; errors: number; warnings: number; reviews: number; issues: Issue[]; note?: string };
const target = (i: Pick1): Target => ({ ...(i.asset ? { asset: i.asset } : { composition: i.composition || '' }), ...(i.lang ? { lang: i.lang } : {}) });
const rel = (ctx: VerifyContext, f: string) => relPath(ctx.project.dir, f);

// frames after a layer starts where continuity/handoff looks: its first moments, while what was there may still be going
const HANDOFF_FRAMES = [2, 6, 12, 20, 30];

export async function inspect(renderer: Renderer, tg: Target, times: number[], theme: Theme, handoffs = false): Promise<Issue[]> {
  const p = await renderer.page(tg, theme);
  try {
    // a module next to runtime.ts, so it shares the stage's core instance
    await p.addScriptTag({ url: `${renderer.baseUrl}/runtime/inspect.ts`, type: 'module' });
    await p.waitForFunction(() => typeof window.MOGA.inspect === 'function');
    const out: Issue[] = [];
    for (const t of times) out.push(...(await p.evaluate((t) => window.MOGA.inspect!(t), t)));
    // where something new comes in (a layer starts, at any depth): is what it lands on still on its way out?
    if (handoffs) {
      const fps = await p.evaluate(() => window.MOGA.compiled.meta.fps);
      const starts = await p.evaluate(() => window.MOGA.starts!());
      const dur = await p.evaluate(() => window.MOGA.compiled.frames / window.MOGA.compiled.meta.fps);
      const at = [...new Set(starts.flatMap((s) => HANDOFF_FRAMES.map((f) => +(s + f / fps).toFixed(3))))].filter((t) => t > 0 && t < dur);
      for (const t of at) out.push(...(await p.evaluate(([t, dt]) => window.MOGA.handoff!(t, dt), [t, 2 / fps] as const)));
    }
    p.errors.forEach((m) => out.push({ rule: 'runtime/error', severity: 'error', message: m, fix: 'Fix the script error in the runtime or component.' }));
    return out;
  } finally {
    await renderer.release(p);
  }
}

type Box = { x: number; y: number; w: number; h: number };
/** An element on screen, with the nested composition it is in (none: the composition itself). */
type Seen = { layer: string; group?: string; box: Box };
/** groups: the nested compositions showing (in a transition, both), outermost first. */
export type OnScreen = { groups: string[]; layers: Seen[] };
/** What is on screen at each time: the nested compositions showing, and every visible element with its box in composition pixels (topmost last) and the
 * nested composition it is in, optionally only those overlapping a region. One page for every time. The agent's way
 * to find "which element is that, there". */
export async function layersAt(renderer: Renderer, tg: Target, times: number[], region?: Box): Promise<OnScreen[]> {
  const p = await renderer.page(tg, 'light');
  try {
    return await p.evaluate(
      ({ times, r }) =>
        times.map((t) => {
          window.renderFrame(t);
          const stage = document.getElementById('stage')!.getBoundingClientRect();
          const out: { layer: string; group?: string; box: { x: number; y: number; w: number; h: number } }[] = [];
          const groups: string[] = [];
          for (const s of document.querySelectorAll<HTMLElement>('#stage > .scene, [data-group]')) {
            if (s.style.display === 'none') continue;
            if (s.dataset.group) groups.push(s.dataset.group);
            for (const l of [...s.querySelectorAll<HTMLElement>('.layer')].filter((x) => x.closest('.scene') === s)) {
              const b = l.getBoundingClientRect();
              const cs = getComputedStyle(l);
              if (!l.dataset.layer || !b.width || !b.height || cs.opacity === '0' || cs.visibility === 'hidden') continue;
              // a nested composition past its end (no loop or hold) keeps its box but draws nothing (runtime.ts)
              const inner = l.classList.contains('composition') ? l.querySelector<HTMLElement>(':scope > .precomp') : null;
              if (l.classList.contains('composition') && (!inner || inner.style.display === 'none')) continue;
              const box = { x: Math.round(b.left - stage.left), y: Math.round(b.top - stage.top), w: Math.round(b.width), h: Math.round(b.height) };
              // pushed out of the frame (a camera move, a push transition): not on screen
              if (box.x >= stage.width || box.y >= stage.height || box.x + box.w <= 0 || box.y + box.h <= 0) continue;
              if (r && !(box.x < r.x + r.w && box.x + box.w > r.x && box.y < r.y + r.h && box.y + box.h > r.y)) continue;
              out.push({ layer: l.dataset.layer, ...(s.dataset.group ? { group: s.dataset.group } : {}), box });
            }
          }
          return { groups, layers: out };
        }),
      { times, r: region ?? null },
    );
  } finally {
    await renderer.release(p);
  }
}

/** Every element on screen in a stretch of frames, once each: when it is first and last seen, and its box at both (an
 * element that moves shows where it went). Frames are sampled at most `max` times through the stretch. */
export function overStretch(frames: number[], fps: number, seen: OnScreen[]) {
  const by = new Map<string, Omit<Seen, 'box'> & { from: number; to: number; boxFrom: Box; boxTo: Box }>();
  seen.forEach((s, k) => {
    const t = +(frames[k] / fps).toFixed(3);
    for (const { box, ...l } of s.layers) {
      const was = by.get(l.layer);
      if (!was) by.set(l.layer, { ...l, from: t, to: t, boxFrom: box, boxTo: box });
      else Object.assign(was, { to: t, boxTo: box });
    }
  });
  return [...by.values()].map(({ boxFrom, boxTo, ...l }) =>
    boxFrom.x === boxTo.x && boxFrom.y === boxTo.y && boxFrom.w === boxTo.w && boxFrom.h === boxTo.h ? { ...l, box: boxFrom } : { ...l, box: boxFrom, boxTo },
  );
}

// frames worth looking at: `per` points through each shot (each group, and the composition when it has elements of its
// own or no groups), the last one on its final frame
export const keyFrames = (c: Compiled, per = 2): number[] => through(shots(c), per);

/** `per` points through each stretch of frames, the last on its final frame. */
export function through(stretches: { startFrame: number; endFrame: number }[], per: number): number[] {
  const fs_: number[] = [];
  for (const s of stretches)
    for (let i = 1; i <= per; i++) fs_.push(i === per ? s.endFrame - 1 : Math.round(s.startFrame + ((s.endFrame - s.startFrame) * i) / per));
  return [...new Set(fs_)].sort((a, b) => a - b);
}

export async function check(ctx: VerifyContext, i: Pick1 & { render?: boolean }): Promise<CheckResult> {
  const c = ctx.project.compiled(target(i));
  const taste = ctx.project.taste();
  const components = ctx.project.components();
  let issues = lintDoc(c, {
    components,
    packaged: Object.keys((ctx.project.config as { packages?: object }).packages ?? {}),
    maxHold: taste.maxHold,
    limits: taste.limits,
    product: { name: ctx.project.name, forbiddenNames: ctx.project.config.forbiddenNames },
    flight: false,
  });
  // the rules that sample every frame, where they do not hold up the thread (core/flight-lint.ts runFlight), in the
  // place lintDoc gives them
  for (const f of await runFlight(c)) issues.push({ rule: f.rule, severity: RULES[f.rule].sev, layer: f.layer, t: f.t, message: f.message, fix: f.fix });
  // a project component the stage could not be given: its source does not build
  for (const l of layersOf(c)) {
    const tag = String(l.props.tag ?? '');
    if (l.type !== 'component' || c.doc.components?.[tag] || components[tag]?.['x-moga-source'] !== 'project') continue;
    const why = buildError(ctx.project.dir, tag);
    if (why)
      issues.push({
        rule: 'component/build',
        severity: RULES['component/build'].sev,
        message: why,
        fix: `Fix components/${tag}/, then look --component ${tag}.`,
        layer: l.id,
      });
  }
  // a file named by an id the project does not have (resolveMedia leaves it as it is)
  for (const l of layersOf(c))
    for (const id of idsIn(l.props))
      issues.push({
        rule: 'media/unknown',
        severity: RULES['media/unknown'].sev,
        message: `media:${id} is not a file of this project`,
        fix: 'Name a file search kind media lists (its address), or import_file it first.',
        layer: l.id,
      });
  // a file the project has, gone from where it was (missing_media): it shows nothing until relinked
  // (the compiled layers name files by where they are, as the stage asks for them: /media/… or a linked video's path)
  const gone = new Map(missingMedia(ctx.project).flatMap((m) => [[m.src, m] as const, [m.linked ? m.path : '/' + m.path, m] as const]));
  const namesIn = (v: unknown, out: string[] = []): string[] => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => namesIn(x, out));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => namesIn(x, out));
    return out;
  };
  if (gone.size)
    for (const l of layersOf(c)) {
      const hit = [...new Set(namesIn(l.props).flatMap((s) => (gone.has(s) ? [gone.get(s)!] : [])))];
      for (const m of hit)
        issues.push({
          rule: 'media/missing',
          severity: RULES['media/missing'].sev,
          message: `${m.name} (${m.src}) is missing: it was at ${m.path}`,
          fix: m.from ? `refetch_media ${m.src}, or relink_media it to a file.` : `relink_media ${m.src} to the file (path, or data with name).`,
          layer: l.id,
        });
    }
  // the person's own rules, from TASTE.md
  issues.push(...checkRules(c, taste.rules));
  // and the rules it wrote as code (lint/<id>.ts): data ones always, ones that read pixels when rendering
  issues.push(...(await runCodeRules(ctx, target(i), c, i.render !== false)));
  // an asset preview's length is made up, so timing rules do not apply to it
  if (i.asset) issues = issues.filter((x) => !x.rule.startsWith('timeline/') && x.rule !== 'motion/dead-hold' && x.rule !== 'text/reading-time');
  if (i.lang && i.lang !== ctx.project.sourceLang) {
    const source = i.asset ? ctx.project.assetDocSource(i.asset) : ctx.project.stageDoc(i.composition || '');
    for (const [s, where] of translate(source, ctx.project.components(), ctx.project.messages(i.lang)).missing)
      for (const w of where.filter((x) => x.layer || i.asset))
        issues.push({
          rule: 'i18n/missing',
          severity: RULES['i18n/missing'].sev,
          layer: w.layer,
          message: `${w.prop}: "${s.slice(0, 32)}" has no ${i.lang} translation, so it shows in ${ctx.project.sourceLang}`,
          fix: `put_strings { lang: "${i.lang}", strings: { ${JSON.stringify(s)}: "…" } }`,
        });
  }
  issues.push(...badExamples(ctx, i));
  // the web version draws no page to measure: the rules on the data are checked, and the answer says so
  const wanted = i.render !== false;
  const measured = wanted && !ctx.renderer.noPages;
  if (measured) {
    const fps = c.meta.fps;
    const ts = shots(c).flatMap((s) => [Math.round((s.startFrame + s.endFrame) / 2) / fps, (s.endFrame - 1) / fps]);
    // the frame a pointer presses its target, where interaction/cursor-target looks at the hotspot
    for (const s of c.groups)
      for (const l of s.layers) {
        const t = l.clicks ? s.layers.find((x) => x.id === l.clicks) : undefined;
        const at = t ? pressAt(t) : null;
        if (at !== null) ts.push(t!.start + at);
      }
    const seen = new Set(issues.map((x) => x.rule + x.layer));
    for (const theme of ['light', 'dark'] as const)
      // the handoff between layers is the same in either theme: looked at once
      for (const x of await inspect(ctx.renderer, target(i), ts, theme, theme === 'light')) {
        const k = x.rule + x.layer;
        if (!seen.has(k)) {
          seen.add(k);
          issues.push({ ...x, theme });
        }
      }
  }
  // a storyboard or contact sheet says it is no film (meta.allow.film): the film's rules are left out
  issues = forComposition(issues, c.meta);
  if (i.asset) issues = issues.map((x) => ({ ...x, asset: i.asset }));
  return {
    target: target(i),
    errors: issues.filter((x) => x.severity === 'error').length,
    warnings: issues.filter((x) => x.severity === 'warn').length,
    reviews: issues.filter((x) => x.severity === 'review').length,
    issues,
    ...(wanted && !measured ? { note: 'the checks that measure the drawn page were left out: only the desktop app runs them' } : {}),
  };
}

/** A target as project CI judged it. */
export type CiResult = Omit<CheckResult, 'issues'> & {
  issues: { rule: string; severity: string; message: string }[];
  visualDiffs: FrameChange[];
  /** golden frames written because there was none (or with update) */
  written: number;
  /** golden frames there that no drawn frame was compared with (update clears them) */
  unused?: number;
  sheets: string[];
  openNotes: Note[];
};
type FrameChange = { frame: number; t: number; theme?: Theme; ratio: number; diff: string };

const ciDirOf = (ctx: VerifyContext) => path.join(ctx.outDir, 'ci');
/** Where project CI draws the frames of `key` (a target's name in golden/). */
export const ciFrames = (ctx: VerifyContext, key: string) => path.join(ciDirOf(ctx), 'frames', key);

/** Drawn frames against the goldens in golden/<key>/: what changed, and how many goldens were written (all of them with
 * `update`, else the ones not there yet). */
export async function againstGoldens(ctx: VerifyContext, key: string, files: Still[], o: { update?: boolean; theme?: Theme } = {}) {
  const { PNG } = await import('pngjs');
  const { frameDiff, MAX_DIFF } = await import('./frame-diff.ts');
  const diffs: FrameChange[] = [];
  let written = 0;
  for (const f of files) {
    const g = goldenPath(path.join(ctx.project.dir, 'golden', key), f.file);
    if (o.update || !fs.existsSync(g)) {
      if (o.update && g.endsWith('.png')) fs.rmSync(g);
      await writeGolden(f.file, o.update ? g.replace(/\.png$/, '.webp') : g);
      written++;
      continue;
    }
    const B = PNG.sync.read(fs.readFileSync(f.file));
    const A = await readGolden(g, B.width, B.height, PNG.sync);
    const D = new PNG({ width: B.width, height: B.height });
    const ratio = A ? frameDiff(A, B.data, B.width, B.height, D.data) : 1;
    // a pixel counts only when neither frame has the other's colour within 2 px (ops/frame-diff.ts): text laid out
    // on another machine (macOS or Linux, another CPU) lands up to a pixel or two over and stays under 0.1% of a
    // frame; 0.3% leaves room for that three times, and a real change to layout or colour moves far more
    if (ratio > MAX_DIFF) {
      const df = path.join(ciDirOf(ctx), 'diff', key, path.basename(f.file));
      fs.mkdirSync(path.dirname(df), { recursive: true });
      fs.writeFileSync(df, PNG.sync.write(D));
      diffs.push({ frame: f.frame, t: +f.t.toFixed(3), ...(o.theme ? { theme: o.theme } : {}), ratio: +ratio.toFixed(4), diff: rel(ctx, df) });
    }
  }
  return { diffs, written };
}

/** The frames of a target side by side in out/ci/. */
export const ciSheet = async (ctx: VerifyContext, name: string, files: Still[]) =>
  rel(ctx, await contactSheet(files, path.join(ciDirOf(ctx), `${name}.png`), 4, ctx.signal));

/** A composition's notes still to be dealt with (a "good" case is a keeper, not something to fix). */
export const openNotes = (project: Project, composition: string): Note[] =>
  notesOf(project, composition).filter((n) => !n.mark && n.status !== 'resolved' && n.verdict !== 'good');

/** Project CI: every composition and asset checked and compared with its goldens. `tsx` judges the compositions written
 * in TSX, from the layer that reads them (ops/registry/ci.ts). */
export async function ci(ctx: VerifyContext, i: { update?: boolean; composition?: string }, tsx: () => Promise<CiResult[]>) {
  const ciDir = ciDirOf(ctx);
  fs.rmSync(ciDir, { recursive: true, force: true });
  // every composition and asset, in every language: translated text can overflow, overlap or go missing
  const base: Target[] = [
    ...ctx.project
      .list('compositions')
      .filter((n) => !i.composition || n === i.composition)
      .map((n) => ({ composition: n })),
    ...(i.composition ? [] : ctx.project.list('assets').map((n) => ({ asset: n }))),
  ];
  const source = ctx.project.sourceLang;
  const targets: Target[] = ctx.project.langs().flatMap((lang) => base.map((tg) => (lang === source ? tg : { ...tg, lang })));
  const results: CiResult[] = [];
  for (const tg of targets) {
    const key: string = (tg.asset !== undefined ? `assets/${tg.asset}` : tg.composition) + (tg.lang ? `@${tg.lang}` : '');
    const l = await check(ctx, { ...tg, render: true });
    const c = ctx.project.compiled(tg);
    const frames = tg.asset ? [c.frames - 1] : keyFrames(c, 2);
    const visualDiffs: FrameChange[] = [];
    const sheets: string[] = [];
    let written = 0;
    for (const theme of ['light', 'dark'] as const) {
      const files = await ctx.renderer.stills(tg, frames, { theme, outDir: ciFrames(ctx, key) });
      const r = await againstGoldens(ctx, key, files, { update: i.update, theme });
      visualDiffs.push(...r.diffs);
      written += r.written;
      if (!tg.asset) sheets.push(await ciSheet(ctx, `${key}-sheet-${theme}`, files));
    }
    results.push({ ...l, visualDiffs, written, sheets, openNotes: tg.composition ? openNotes(ctx.project, tg.composition) : [] });
  }
  results.push(...(await tsx()));
  // a check that looked at nothing says nothing about the project: it must not read as a pass
  if (!results.length)
    throw new Error(i.composition ? `no composition ${i.composition} to check` : 'nothing to check: the project has no composition and no asset');
  const failed = results.filter((r) => r.errors || r.visualDiffs.length);
  // each taste rule still says what its good and bad cases said when it was accepted
  const rules = ctx.project.taste().rules;
  const tasteRegressions = rules.flatMap((r) => regressions(r).map((m) => `${r.id}: ${m}`));
  const report = {
    verdict: failed.length || tasteRegressions.length ? 'fail' : 'pass',
    review: results.some((r) => r.openNotes.length) ? 'open-notes' : 'ready-for-human',
    taste: { rules: rules.length, regressions: tasteRegressions },
    results,
  };
  fs.mkdirSync(ciDir, { recursive: true });
  fs.writeFileSync(path.join(ciDir, 'report.json'), JSON.stringify(report, null, 2));
  return {
    verdict: report.verdict,
    review: report.review,
    report: rel(ctx, path.join(ciDir, 'report.json')),
    taste: report.taste,
    summary: results.map((r) => ({
      target: (r.target.asset ? 'asset ' + r.target.asset : r.target.composition) + (r.target.lang ? ` (${r.target.lang})` : ''),
      errors: r.errors,
      warnings: r.warnings,
      reviews: r.reviews,
      visualDiffs: r.visualDiffs.length,
      ...(r.written ? { goldensWritten: r.written } : {}),
      ...(r.unused ? { goldensUnused: r.unused } : {}),
    })),
  };
}

// Bad examples are failing test cases: the element a person marked bad must not come back unchanged.
function badExamples(ctx: VerifyContext, i: Pick1): Issue[] {
  const bad = new Library(ctx.project).examples({ verdict: 'bad' });
  if (!bad.length) return [];
  const assets = ctx.project.assets();
  const issue = (e: Example, layer?: string): Issue => ({
    rule: 'example/repeat',
    severity: RULES['example/repeat'].sev,
    ...(layer ? { layer } : {}),
    example: e.id,
    message: `${e.scope === 'asset' ? `asset ${e.asset}` : e.scope} is unchanged from bad example ${e.id}: ${e.note}`,
    fix: `Change it so the problem is gone (get_example ${e.id} shows what was judged), or, if the judgement no longer holds, remove_example ${e.id}.`,
  });
  if (i.asset) {
    const h = fingerprint(assets[i.asset]);
    return bad.filter((e) => e.scope === 'asset' && e.hash === h).map((e) => issue(e));
  }
  const doc = ctx.project.get('compositions', i.composition || '');
  return repeats(doc, assets, bad).map((r) => issue(r.example, r.layer));
}

export type GuardProof = { example: string; rule: string; caught: boolean; issues: Issue[] };
/** Run a bad example as its own document and show that its guard rule catches it (the regression test). */
export async function proveGuard(ctx: VerifyContext, e: Example, rule: string): Promise<GuardProof> {
  const name = 'zz-example-' + e.id;
  const doc = regressionDoc(e);
  const kind = doc ? 'compositions' : 'assets';
  ctx.project.put(kind, name, doc ?? e.snapshot);
  try {
    const r = await check(ctx, { ...(doc ? { composition: name } : { asset: name }), render: true });
    const hits = r.issues.filter((x) => x.rule === rule && x.rule !== 'example/repeat');
    return { example: e.id, rule, caught: hits.length > 0, issues: hits };
  } finally {
    ctx.project.remove(kind, name);
  }
}
