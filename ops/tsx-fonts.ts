// The fonts a TSX composition's texts name, checked to be ones the project draws with. The engine draws only the faces
// MOGA brings, its packs' and the project's own (ops/project-fonts.ts); a text in any other family is drawn in the
// fallback, Noto Sans SC, with nothing said. An agent that wrote an installed family's name saw another font in the
// picture and could not tell why, so `lint` says which text names what, and how to bring the font in.
import type { Lint } from '../core/chat-rpc.ts';
import { RULES } from '../core/lint.ts';
import { broughtSheets } from './brought-sheets.ts';
import { projectFamilies, sheetFamilies } from './project-fonts.ts';
import type { TsxFile } from './tsx-compile.ts';

/** The names a text gives MOGA's own stacks, and CSS's generic families. */
const NAMES = ['sans', 'serif', 'mono', 'flex', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'];

let brought: Promise<Set<string>> | undefined;
/** The families every project draws with, in lower case. */
function own(): Promise<Set<string>> {
  brought ??= broughtSheets().then((sheets) => new Set([...NAMES, ...sheets.flatMap(sheetFamilies)].map((f) => f.toLowerCase())));
  brought.catch(() => (brought = undefined));
  return brought;
}

/** One finding for each text set in a family the project does not draw with. A stack is fine while it names one. */
export async function fontFindings(dir: string, fonts: TsxFile[] = []): Promise<Lint['issues']> {
  if (!fonts.length) return [];
  const ours = await own();
  const has = new Set(projectFamilies(dir).map((f) => f.toLowerCase()));
  return fonts.flatMap(({ element, attr, name }) => {
    const stack = name.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''));
    if (stack.some((f) => ours.has(f.toLowerCase()) || has.has(f.toLowerCase()))) return [];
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
