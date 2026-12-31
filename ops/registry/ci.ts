// Project CI (`moga ci`): the operation, and how it checks the compositions in TSX: the same lint `lint` gives, and
// frames drawn by the engine against the goldens. Part of the operation registry (DP6), which reads TSX; verification
// (ops/verify.ts, DP5) judges.
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { compileTsx } from '../tsx-compile.ts';
import { tsxNames } from '../tsx-list.ts';
import { readerFor } from '../inbox.ts';
import { againstGoldens, ci, ciFrames, ciSheet, openNotes, type CiResult } from '../verify.ts';
import { S } from './inputs.ts';
import { tsxLint } from './tsx-read.ts';

/** The frames of a TSX composition worth keeping a golden of: the middles of equal stretches of about 1.5 s, 4 to 24 of
 * them. They follow from its length alone, so retiming what is in it compares the same frames. */
function goldenFrames(duration: number, fps: number): number[] {
  const total = Math.max(1, Math.round(duration * fps));
  const n = Math.min(24, Math.max(4, Math.round(duration / 1.5)));
  return [...new Set(Array.from({ length: n }, (_, k) => Math.floor(((k + 0.5) * total) / n)))];
}

/** Every TSX composition (or the one named) in every language. A film draws in its own theme, so each frame has one
 * golden, `golden/<composition>[@lang]/f00042.webp`. */
async function tsxCi(ctx: Context, i: { update?: boolean; composition?: string }): Promise<CiResult[]> {
  const { project } = ctx;
  const out: CiResult[] = [];
  const names = tsxNames(project).filter((n) => !i.composition || n === i.composition);
  for (const l of project.langs())
    for (const composition of names) {
      const lang = l === project.sourceLang ? undefined : l;
      const target = { composition, ...(lang ? { lang } : {}) };
      const key = composition + (lang ? `@${lang}` : '');
      const lint = await tsxLint(ctx, `compositions/${composition}.tsx`, { render: true, lang });
      const result: CiResult = {
        target,
        errors: lint.errors,
        warnings: lint.warnings,
        reviews: lint.reviews ?? 0,
        issues: lint.issues,
        visualDiffs: [],
        written: 0,
        sheets: [],
        openNotes: openNotes(project, composition, readerFor(ctx)),
      };
      out.push(result);
      // one that does not compile has no frames: its errors fail the check
      if (lint.errors) continue;
      const { composition: f } = await compileTsx(project.dir, `compositions/${composition}.tsx`, undefined, lang);
      if (!f) throw new Error(`compositions/${composition}.tsx has no <Composition>`);
      const files = await ctx.renderer.stills(target, goldenFrames(f.duration, f.fps), { outDir: ciFrames(ctx, key) });
      if (i.update) fs.rmSync(path.join(project.dir, 'golden', key), { recursive: true, force: true });
      const r = await againstGoldens(ctx, key, files, { update: i.update });
      result.visualDiffs = r.diffs;
      result.written = r.written;
      // goldens of frames no longer drawn: its length changed, or they are from before it was in TSX
      const drawn = new Set(files.map((x) => path.parse(x.file).name));
      const kept = path.join(project.dir, 'golden', key);
      result.unused = fs.readdirSync(kept).filter((g) => !drawn.has(path.parse(g).name)).length;
      result.sheets = [await ciSheet(ctx, `${key}-sheet`, files)];
    }
  return out;
}

export const CI: Operation = {
  name: 'ci',
  writes: true,
  fr: 'FR5',
  description:
    'Project CI: lint every composition in every language, draw frames through each and compare them with the golden frames in golden/ (a frame with no golden yet gets one: goldensWritten; goldens no frame uses any more: goldensUnused, cleared by update), and write contact sheets and out/ci/report.json. It renders, so it is slow: while working use lint on one composition, and run ci before you finish. update=true rewrites the goldens with what renders now; do that only once the person agreed to the new look.',
  input: {
    type: 'object',
    properties: {
      update: { type: 'boolean', default: false, description: 'Replace the golden frames with the ones rendered now' },
      composition: S.composition,
    },
  },
  run: (ctx, i) => ci(ctx, i, () => tsxCi(ctx, i)),
};
