// Fonts (FR1): the ones a text can take, and a family installed on this computer copied into the project, which
// draws only with fonts it carries (docs/decisions/web.md section 8, ops/project-fonts.ts). Part of the operation
// registry (DP6): ops/registry.ts lists these in OPERATIONS at their place.
import { exclusive } from '../history.ts';
import { mayWrite } from '../live-sync.ts';
import { systemFonts } from '../fonts.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { addFont, installedFaces, projectFamilies } from '../project-fonts.ts';

export const FONT_OPERATIONS: Operation[] = [
  rpcOperation('list_fonts', {
    fr: 'FR1',
    description:
      "List the fonts a text layer can take (props.font takes a family name as well as sans, serif, mono or flex): the four MOGA brings, the project's own (its fonts/ folder), and the families installed on this machine, which draw only once add_font has copied them into the project.",
    run: async (ctx) => ({ bundled: ['sans', 'serif', 'mono', 'flex'], project: projectFamilies(ctx.project.dir), system: await systemFonts() }),
  }),
  rpcOperation('add_font', {
    fr: 'FR1',
    description:
      'Copy a font family installed on this machine into the project (its fonts/ folder, named in fonts/fonts.css), so text in it draws the same on every computer, in renders and on the web. Refused when the family is not installed here or its licence forbids embedding it.',
    positional: ['family'],
    writes: true,
    idempotent: true,
    prepare: async () => installedFaces(),
    run: (ctx, i, installed) =>
      exclusive(ctx.project, () => {
        mayWrite(ctx.project);
        return addFont(ctx.project.dir, i.family, installed);
      }),
  }),
];
