// Every component of a project as the Hub's live preview shows it (hub/stage.ts: its x-moga-preview, else the whole
// 1920×1080 frame on its own clock), rendered in light and dark and measured, so a preview that shows nothing, is cut
// off at the frame's edge or never moves is found before it is published.
//   node scripts/preview-audit.ts <project dir>… [--out <dir>]
// For each component it prints how much of the frame shows something (ink, the most in any frame), whether ink
// touches the frame's edge, how much it moves between frames, and its contact sheets; a line starting "!" needs a look.
// Exits 1 when any preview is blank.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { previewHint } from '../ops/component-build.ts';
import { inkOf } from '../ops/ink.ts';
import { PREVIEW_SECONDS } from '../hub/stage.ts';

type Frame = { file: string; t?: number; theme?: string };
type Measure = { ink: number; edge: boolean; motion: number };

function measure(files: string[]): Measure {
  const frames = files.map((f) => inkOf(fs.readFileSync(f)));
  let motion = 0;
  for (let k = 1; k < frames.length; k++) {
    const a = frames[k - 1]!.png.data,
      b = frames[k]!.png.data;
    let d = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 48) d++;
    motion = Math.max(motion, d / (a.length / 4));
  }
  return {
    ink: Math.max(...frames.map((f) => f.ink)),
    edge: frames.some((f) => f.edge),
    motion,
  };
}

export async function auditPreviews(dirs: string[], out: string) {
  let blank = 0;
  for (const src of dirs) {
    // a copy, so the frames it renders land outside the project
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-preview-audit-'));
    // (only the project's own out folder: a component named outline-… still goes)
    const skip = path.join(path.resolve(src), 'out');
    fs.cpSync(path.resolve(src), dir, {
      recursive: true,
      filter: (s) => s !== skip && !s.startsWith(skip + path.sep),
    });
    const ctx = createContext(dir);
    try {
      for (const [tag, schema] of Object.entries(ctx.project.components())) {
        const hinted = Object.keys(previewHint(schema)).length > 0;
        // as the Hub shows it: a component with no x-moga-preview plays on its own clock, nothing swept
        const r = (await registry.run(
          'preview_component',
          {
            tag,
            frames: 8,
            dur: previewHint(schema).dur ?? PREVIEW_SECONDS,
            ...(hinted ? {} : { anim: [] }),
          },
          ctx,
        )) as {
          sheets: Record<string, string>;
          frames: Frame[];
          errors: string[];
        };
        const byTheme = (th: string) => r.frames.filter((f) => f.theme === th || f.file.includes(th)).map((f) => path.join(dir, f.file));
        const m = {
          light: measure(byTheme('light')),
          dark: measure(byTheme('dark')),
        };
        const name = `${path.basename(src)}-${tag}`;
        fs.mkdirSync(out, { recursive: true });
        for (const [th, f] of Object.entries(r.sheets)) fs.copyFileSync(path.join(dir, f), path.join(out, `${name}-${th}.png`));
        const worst = Math.min(m.light.ink, m.dark.ink);
        // a component over the whole frame (no box of its own) may well reach its edge
        const boxed = previewHint(schema).w !== undefined || previewHint(schema).h !== undefined;
        const flags = [
          worst < 0.001 && 'blank',
          boxed && (m.light.edge || m.dark.edge) && 'touches the edge',
          Math.max(m.light.motion, m.dark.motion) < 0.002 && 'still',
          r.errors.length && `errors: ${r.errors.join('; ')}`,
          !hinted && 'no x-moga-preview',
        ].filter(Boolean);
        if (worst < 0.001) blank++;
        const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
        console.log(
          `${flags.length ? '!' : ' '} ${name.padEnd(34)} ink ${pct(m.light.ink)}/${pct(m.dark.ink)}  motion ${pct(Math.max(m.light.motion, m.dark.motion))}  ${flags.join(', ')}`,
        );
      }
    } finally {
      await ctx.renderer.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return blank;
}

if (import.meta.filename === process.argv[1]) {
  const args = process.argv.slice(2);
  const o = args.indexOf('--out');
  const out = path.resolve(o >= 0 ? args.splice(o, 2)[1]! : 'out/preview-audit');
  const blank = await auditPreviews(args, out);
  console.log(`sheets in ${path.relative(process.cwd(), out)}`);
  process.exit(blank ? 1 : 0);
}
