// The fonts a TSX composition's texts name, checked to be ones the project draws with. The engine draws only the faces
// MOGA brings, its packs' and the project's own (ops/project-fonts.ts); a text in any other family is drawn in the
// fallback, Noto Sans SC, with nothing said. An agent that wrote an installed family's name saw another font in the
// picture and could not tell why, so `lint` says which text names what, and how to bring the font in.
import fs from 'node:fs';
import path from 'node:path';
import type { Lint } from '../core/chat-rpc.ts';
import { RULES } from '../core/lint.ts';
import { projectFamilies, sheetFamilies } from './project-fonts.ts';
import { fromModules } from './stage-server.ts';
import type { TsxFile } from './tsx-compile.ts';

const RUNTIME = path.resolve(import.meta.dirname, '../runtime');
const PACKS = path.resolve(import.meta.dirname, '../engine/library');
/** The names a text gives MOGA's own stacks, and CSS's generic families. */
const NAMES = ['sans', 'serif', 'mono', 'flex', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'];

const text = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

let brought: Set<string> | undefined;
/** The families every project draws with: the stage's (the sheets runtime/stage.html links) and the packs'. */
function own(): Set<string> {
  if (brought) return brought;
  const stage = [...text(path.join(RUNTIME, 'stage.html')).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => path.resolve(RUNTIME, m[1]!));
  const packs = fs.existsSync(PACKS) ? fs.readdirSync(PACKS).map((pack) => path.join(PACKS, pack, 'fonts.css')) : [];
  const families = [...stage.map((f) => fromModules(f) ?? f), ...packs].flatMap((f) => sheetFamilies(text(f)));
  return (brought = new Set([...NAMES, ...families].map((f) => f.toLowerCase())));
}

/** One finding for each text set in a family the project does not draw with. A stack is fine while it names one. */
export function fontFindings(dir: string, fonts: TsxFile[] = []): Lint['issues'] {
  if (!fonts.length) return [];
  const has = new Set(projectFamilies(dir).map((f) => f.toLowerCase()));
  return fonts.flatMap(({ element, attr, name }) => {
    const stack = name.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''));
    if (stack.some((f) => own().has(f.toLowerCase()) || has.has(f.toLowerCase()))) return [];
    return [
      {
        rule: 'font/missing',
        severity: RULES['font/missing'].sev,
        element,
        param: attr,
        message: `the project has no font ${stack[0]}, so the text is drawn in Noto Sans SC`,
        fix: `add_font { family: ${JSON.stringify(stack[0])} } copies it into the project when it is installed here (list_fonts lists what is), or use sans, serif, mono or flex.`,
      },
    ];
  });
}
