// Project CI (DP5): frames compared with their goldens, and the report.
import fs from 'node:fs';
import path from 'node:path';
import { regressions } from '../core/taste-rules.ts';
import type { Note } from '../core/types.ts';
import type { Project, Target } from './project.ts';
import { contactSheet, type Renderer, type Still, type Theme } from './render.ts';
import { notesOf } from './feedback.ts';
import { relPath } from './rel.ts';
import { goldenPath, readGolden, writeGolden } from './golden.ts';

// What verification needs from the caller (a subset of the operation context, which lives a level up).
export type VerifyContext = { project: Project; renderer: Renderer; outDir: string; signal?: AbortSignal };
const rel = (ctx: VerifyContext, f: string) => relPath(ctx.project.dir, f);

type Box = { x: number; y: number; w: number; h: number };
/** An element on screen, with the nested composition it is in (none: the composition itself). */
type Seen = { layer: string; group?: string; box: Box };
/** groups: the nested compositions showing (in a transition, both), outermost first. */
export type OnScreen = { groups: string[]; layers: Seen[] };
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

/** `per` points through each stretch of frames, the last on its final frame. */
export function through(stretches: { startFrame: number; endFrame: number }[], per: number): number[] {
  const fs_: number[] = [];
  for (const s of stretches)
    for (let i = 1; i <= per; i++) fs_.push(i === per ? s.endFrame - 1 : Math.round(s.startFrame + ((s.endFrame - s.startFrame) * i) / per));
  return [...new Set(fs_)].sort((a, b) => a - b);
}

/** A target as project CI judged it. */
export type CiResult = {
  target: Target;
  errors: number;
  warnings: number;
  reviews: number;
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

/** Project CI: every composition judged (`judged`, by the layer that reads them: ops/registry/ci.ts), and the report. */
export async function ci(ctx: VerifyContext, i: { composition?: string }, judged: () => Promise<CiResult[]>) {
  const ciDir = ciDirOf(ctx);
  fs.rmSync(ciDir, { recursive: true, force: true });
  const results = await judged();
  // a check that looked at nothing says nothing about the project: it must not read as a pass
  if (!results.length) throw new Error(i.composition ? `no composition ${i.composition} to check` : 'nothing to check: the project has no composition');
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
      target: r.target.composition + (r.target.lang ? ` (${r.target.lang})` : ''),
      errors: r.errors,
      warnings: r.warnings,
      reviews: r.reviews,
      visualDiffs: r.visualDiffs.length,
      ...(r.written ? { goldensWritten: r.written } : {}),
      ...(r.unused ? { goldensUnused: r.unused } : {}),
    })),
  };
}
