// Verification (DP5): run the rules against a target and compare frames with goldens.
// Data rules come from core/lint.js; render rules from runtime/inspect.js, injected into a stage page
// so the stage itself never carries lint code.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MG, REPO } from './project.mjs';
import { contactSheet } from './render.mjs';

const { lintDoc } = createRequire(import.meta.url)('../core/lint.js');
const INSPECT = path.join(REPO, 'runtime/inspect.js');
const target = (i) => (i.asset ? { asset: i.asset } : { composition: i.composition });
const rel = (ctx, f) => path.relative(ctx.project.dir, f);

export async function inspect(renderer, tg, times, theme) {
  const p = await renderer.page(tg, theme);
  try {
    await p.addScriptTag({ path: INSPECT });
    const out = [];
    for (const t of times) out.push(...(await p.evaluate((t) => window.MOGA.inspect(t), t)));
    p.errors.forEach((m) => out.push({ rule: 'runtime/error', severity: 'error', message: m, fix: 'Fix the script error in the runtime or component.' }));
    return out;
  } finally {
    await p.close();
  }
}

export function keyTimes(c, per = 2) {
  const ts = [];
  for (const s of c.scenes) for (let i = 1; i <= per; i++) ts.push(+(s.start + ((s.end - s.start) * i) / per - (i === per ? 1 / c.meta.fps : 0)).toFixed(3));
  return [...new Set(ts)].sort((a, b) => a - b);
}

export async function check(ctx, i) {
  const c = ctx.project.compiled(target(i));
  let issues = lintDoc(c);
  if (i.asset) issues = issues.filter((x) => !x.rule.startsWith('timeline/') && x.rule !== 'motion/dead-hold');
  if (i.render !== false) {
    const ts = c.scenes.flatMap((s) => [+((s.start + s.end) / 2).toFixed(3), +(s.end - 0.04).toFixed(3)]);
    const seen = new Set(issues.map((x) => x.rule + x.scene + x.layer));
    for (const theme of ['light', 'dark'])
      for (const x of await inspect(ctx.renderer, target(i), ts, theme)) {
        const k = x.rule + x.scene + x.layer;
        if (!seen.has(k)) {
          seen.add(k);
          issues.push({ ...x, theme });
        }
      }
  }
  if (i.asset) issues = issues.map((x) => ({ ...x, asset: i.asset }));
  return {
    target: target(i),
    errors: issues.filter((x) => x.severity === 'error').length,
    warnings: issues.filter((x) => x.severity !== 'error').length,
    issues,
  };
}

export async function ci(ctx, i) {
  const { PNG } = await import('pngjs');
  const pixelmatch = (await import('pixelmatch')).default;
  const ciDir = path.join(ctx.outDir, 'ci');
  fs.rmSync(ciDir, { recursive: true, force: true });
  const targets = [
    ...ctx.project
      .list('compositions')
      .filter((n) => !i.composition || n === i.composition)
      .map((n) => ({ composition: n })),
    ...(i.composition ? [] : ctx.project.list('assets').map((n) => ({ asset: n }))),
  ];
  const results = [];
  for (const tg of targets) {
    const key = tg.asset ? `assets/${tg.asset}` : tg.composition;
    const l = await check(ctx, { ...tg, render: true });
    const c = ctx.project.compiled(tg);
    const times = tg.asset ? [+(MG.duration(c) - 1 / 30).toFixed(3)] : keyTimes(c, 2);
    const diffs = [];
    const sheets = [];
    for (const theme of ['light', 'dark']) {
      const files = await ctx.renderer.stills(tg, times, { theme, outDir: path.join(ciDir, 'frames', key) });
      for (const f of files) {
        const g = path.join(ctx.project.dir, 'golden', key, path.basename(f.file));
        if (i.update || !fs.existsSync(g)) {
          fs.mkdirSync(path.dirname(g), { recursive: true });
          fs.copyFileSync(f.file, g);
          continue;
        }
        const A = PNG.sync.read(fs.readFileSync(g)),
          B = PNG.sync.read(fs.readFileSync(f.file));
        const D = new PNG({ width: A.width, height: A.height });
        const n = A.width === B.width && A.height === B.height ? pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 }) : A.width * A.height;
        const ratio = n / (A.width * A.height);
        if (ratio > 0.001) {
          const df = path.join(ciDir, 'diff', key, path.basename(f.file));
          fs.mkdirSync(path.dirname(df), { recursive: true });
          fs.writeFileSync(df, PNG.sync.write(D));
          diffs.push({ t: f.t, theme, ratio: +ratio.toFixed(4), diff: rel(ctx, df) });
        }
      }
      if (!tg.asset) sheets.push(rel(ctx, contactSheet(files, path.join(ciDir, `${tg.composition}-sheet-${theme}.png`))));
    }
    results.push({
      target: tg,
      errors: l.errors,
      warnings: l.warnings,
      issues: l.issues,
      visualDiffs: diffs,
      sheets,
      openNotes: tg.composition ? (ctx.project.get('compositions', tg.composition).notes || []).filter((n) => n.status !== 'resolved') : [],
    });
  }
  const failed = results.filter((r) => r.errors || r.visualDiffs.length);
  const report = { verdict: failed.length ? 'fail' : 'pass', review: results.some((r) => r.openNotes.length) ? 'open-notes' : 'ready-for-human', results };
  fs.mkdirSync(ciDir, { recursive: true });
  fs.writeFileSync(path.join(ciDir, 'report.json'), JSON.stringify(report, null, 2));
  return {
    verdict: report.verdict,
    review: report.review,
    report: rel(ctx, path.join(ciDir, 'report.json')),
    summary: results.map((r) => ({
      target: r.target.asset ? 'asset ' + r.target.asset : r.target.composition,
      errors: r.errors,
      warnings: r.warnings,
      visualDiffs: r.visualDiffs.length,
    })),
  };
}
