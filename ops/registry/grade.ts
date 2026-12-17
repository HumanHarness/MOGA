// Colour grading (FR1): the adjustment element and the LUT it reads. Part of the operation registry (DP6):
// ops/registry/compositions.ts lists these among the operations that add elements.
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import type { Layer } from '../../core/types.ts';
import { findElement } from '../../core/core.ts';
import { ADJUSTMENT_PROPS, parseCube } from '../../core/grade.ts';
import { relPath } from '../rel.ts';
import { S } from './inputs.ts';
import { listOf, mutateComposition } from './editing.ts';
import { coded } from '../../core/error-code.ts';

/** A .cube LUT kept in the project: one outside it is copied to media/luts/. Its project path and what it is. */
export function keepLut(dir: string, file: string): { path: string; lut: { title?: string; size: number } } {
  const from = path.resolve(dir, file);
  if (!from.toLowerCase().endsWith('.cube')) throw new Error('lut must be a .cube file');
  const text = fs.readFileSync(from, 'utf8');
  const cube = parseCube(text);
  const lut = { size: cube.size, ...(cube.title ? { title: cube.title } : {}) };
  const inProject = !path.relative(path.join(dir, 'media'), from).startsWith('..');
  const dest = inProject ? from : path.join(dir, 'media', 'luts', path.basename(from));
  if (!inProject) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest) && fs.readFileSync(dest, 'utf8') !== text)
      throw new Error(`${relPath(dir, dest)} exists already with another LUT: rename the file`);
    fs.writeFileSync(dest, text);
  }
  return { path: relPath(dir, dest), lut };
}

export const GRADE_OPERATIONS: Operation[] = [
  {
    name: 'add_adjustment',
    fr: 'FR1',
    description:
      "Add an adjustment element: it colour-grades everything drawn before it in its composition, the ground included, as After Effects' and DaVinci's adjustment layers do; what comes after it is drawn over it ungraded. The grade is exposure (stops), contrast (-1 to 1, about mid grey), saturation (0 to 2, 1 neutral), temperature (-1 cool to 1 warm), tint (-1 green to 1 magenta), curve (master curve: [[in, out], …] on 0–1 display values) and lut (a .cube 3D LUT: an absolute path or a path in the project, copied to media/luts/), with lutMix (0–1); the element's opacity is how much of the whole grade shows. Numbers keyframe like any prop with edit_elements, so a grade can move (a flash to warm, a fade to grey). It covers the whole frame and has no box. `at` puts it in the composition's element list (index; default: on top, grading everything). The Studio preview, the web version's export and the desktop render paint it with the same shader, so the preview is what renders; a preview that cannot draw HTML into a canvas (Safari's WebKit, as the Mac app's preview) shows it without the LUT, and the render is still exact. Code elements under it are not drawn (their sandboxed pages cannot be read back): put them over it.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        into: { type: 'string', description: 'A composition nested inline in this one to put it in (default: this composition itself)' },
        id: { type: 'string', description: 'Element id (default: "grade")' },
        at: { type: 'integer', minimum: 0, description: 'Index in the element list it goes in (default: the end, on top of everything)' },
        exposure: { type: 'number', minimum: -8, maximum: 8 },
        contrast: { type: 'number', minimum: -1, maximum: 1 },
        saturation: { type: 'number', minimum: 0, maximum: 2 },
        temperature: { type: 'number', minimum: -1, maximum: 1 },
        tint: { type: 'number', minimum: -1, maximum: 1 },
        curve: {
          type: 'array',
          minItems: 2,
          items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number', minimum: 0, maximum: 1 } },
          description: 'Master curve points [in, out], e.g. [[0, 0.04], [0.5, 0.5], [1, 0.96]] lifts blacks and rolls off whites',
        },
        lut: { type: 'string', description: 'A .cube file: an absolute path, or one in the project' },
        lutMix: { type: 'number', minimum: 0, maximum: 1 },
        opacity: { type: 'number', minimum: 0, maximum: 1 },
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const id = i.id ?? 'grade';
      const props: Record<string, unknown> = {};
      for (const k of [...ADJUSTMENT_PROPS, 'opacity']) if (i[k] !== undefined && k !== 'lut') props[k] = i[k];
      let lut: { title?: string; size: number } | undefined;
      if (i.lut !== undefined) {
        const kept = keepLut(ctx.project.dir, String(i.lut));
        lut = kept.lut;
        props.lut = '/' + kept.path;
      }
      mutateComposition(ctx, i.composition, (d) => {
        if (findElement(d, id)) throw coded('element/taken', { id }, `${i.composition} has an element "${id}" already: pass another id`);
        const list = listOf(d, i.into);
        list.splice(Math.min(i.at ?? list.length, list.length), 0, { id, type: 'adjustment', props: props as Layer['props'] });
      });
      return { composition: i.composition, element: id, props, ...(lut ? { lut } : {}) };
    },
  },
];
