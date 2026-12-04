// Making a project (FR1): new_project, which makes a new project with its main composition (made by new_composition,
// as any composition is) or copies the sample. Part of the operation registry (DP6): ops/registry.ts lists it in
// OPERATIONS at its place, so the order every surface shows stays the same.
import path from 'node:path';
import type { Context } from '../context.ts';
import { runOperation, type Operation } from '../operation.ts';
import { Project as ProjectDir } from '../project.ts';
import * as projects from '../projects.ts';

export const PROJECT_OPERATIONS: Operation[] = [
  {
    name: 'new_project',
    writes: true,
    fr: 'FR1',
    description:
      "Make a project: a new one (moga.json, compositions/, assets/, media/) holding its main composition `main` (1920×1080, 30 fps, 10 s, no element yet; titled in lang), or with sample: a copy of MOGA's sample project (a short film with footage, pictures and music to try things on; the copy is the person's own). In dir, or a folder named after it in the MOGA home; a sample already copied there is opened again. Returns its id and, for a new one, its composition.",
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80, description: 'Project name' },
        dir: { type: 'string', description: 'Folder to make it in (default: one named after it in the MOGA home)' },
        sample: { type: 'boolean', description: "Start from MOGA's sample project." },
        lang: {
          type: 'string',
          description:
            "The person's language: zh (and zh-Hant) titles the main composition and picks the sample in Chinese, anything else in English. Default en.",
        },
      },
    },
    positional: ['name'],
    run: async (ctx, i) => {
      const p = projects.newProject(i.name, i.dir, !!i.sample, i.lang);
      if (i.sample) return p;
      // the main composition, made as new_composition makes any, so the project opens on something to work in
      const there = new ProjectDir(p.dir);
      const at = { surface: ctx.surface, project: there, outDir: path.join(there.dir, 'out'), lintAtEnd: true } as Context;
      const zh = (i.lang ?? 'en').startsWith('zh');
      const { title, ...main } = projects.MAIN_COMPOSITION;
      await runOperation(
        'new_composition',
        { ...main, title: zh ? title.zh : title.en, message: zh ? '新项目的主合成' : 'main composition of the new project' },
        at,
      );
      return { ...p, composition: main.name };
    },
  },
];
