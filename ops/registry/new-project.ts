// Making and keeping projects (FR1): new_project, which makes a new project with its main composition (made by
// new_composition, as any composition is), and what the start screen's menu on a project does to it: rename it, copy
// it, take it off the list, delete it (those two closing it first wherever it is open, with close). Part of the
// operation registry (DP6): ops/registry.ts lists them in OPERATIONS at their place, so the order every surface shows
// stays the same.
import path from 'node:path';
import type { Context } from '../context.ts';
import { runOperation, type Operation } from '../operation.ts';
import { Project as ProjectDir } from '../project.ts';
import * as projects from '../projects.ts';
import { toTrash } from '../trash.ts';
import { stopTurnsIn, workingIn } from '../../agent/working.ts';

const CLOSE = {
  type: 'boolean',
  default: false,
  description:
    'Close it first wherever it is open: stop the AI answering in it (as the stop button does) and let go of what serves it (its live updates, folder watches and renderer), so a Studio window on it goes back to the start screen or closes. Never the project an agent itself works in.',
} as const;

/** Before a project is deleted or taken off the list: refused for the project an agent's own turn works in, which
 * stays its floor; with close, every turn in it is stopped and what serves it lets it go; without it, refused for the
 * project this call runs in and, when deleting, for one the AI is answering in. */
async function closing(ctx: Context, id: string, close: boolean | undefined, deleting: boolean) {
  const e = projects.listProjects().find((p) => p.id === id);
  if (!e) return;
  const own = !!ctx.project && projects.idOf(ctx.project.dir) === id;
  if (own && close && (ctx.by || ctx.surface === 'mcp')) throw new Error('an agent works in this project: it is not closed from its own turn');
  if (!close) {
    if (!deleting) return;
    if (own) throw new Error('this project is open: close it before deleting it (close: true closes it first)');
    if (workingIn(e.dir)) throw new Error(`the AI is answering in "${e.name}": stop it or let it finish before deleting the project (close: true stops it)`);
    return;
  }
  await stopTurnsIn(e.dir);
  projects.closeProject(id, e.dir);
}

export const PROJECT_OPERATIONS: Operation[] = [
  {
    name: 'new_project',
    writes: true,
    fr: 'FR1',
    description:
      "Make a project: a new one (moga.json, compositions/, assets/, media/) holding its main composition `main` (1920×1080, 30 fps, 10 s, no element yet; titled in lang). In dir, or a folder named after it in the MOGA home. MOGA's sample project is not made here: it is the official project package @moga/sample (Chinese) or @moga/sample-en, opened with hub_import. Returns its id and its composition.",
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80, description: 'Project name' },
        dir: { type: 'string', description: 'Folder to make it in (default: one named after it in the MOGA home)' },
        lang: {
          type: 'string',
          description: "The person's language: zh (and zh-Hant) titles the main composition in Chinese, anything else in English. Default en.",
        },
      },
    },
    positional: ['name'],
    run: async (ctx, i) => {
      const p = projects.newProject(i.name, i.dir);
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
  {
    name: 'rename_project',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'Rename a project (id from list_projects): the name in its moga.json, which the start screen and its windows show. Its folder stays where it is, so its id holds. Returns the project.',
    input: {
      type: 'object',
      required: ['id', 'name'],
      properties: { id: { type: 'string', pattern: '^p[0-9a-f]{10}$' }, name: { type: 'string', minLength: 1, maxLength: 80 } },
    },
    positional: ['id', 'name'],
    run: (_ctx, i) => projects.renameProject(i.id, i.name.trim()),
  },
  {
    name: 'duplicate_project',
    writes: true,
    fr: 'FR1',
    description:
      'Copy a project (id from list_projects) beside its folder as a project of its own named name (its folder, all but out/: renders are made again), and list it as opened now. The copy is its own: changing it never changes the original. Returns the copy.',
    input: {
      type: 'object',
      required: ['id', 'name'],
      properties: { id: { type: 'string', pattern: '^p[0-9a-f]{10}$' }, name: { type: 'string', minLength: 1, maxLength: 80 } },
    },
    positional: ['id', 'name'],
    run: (_ctx, i) => projects.duplicateProject(i.id, i.name.trim()),
  },
  {
    name: 'forget_project',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'Take a project (id from list_projects) off the list of projects; its folder stays as it is, and open_project lists it again. close: true closes it first wherever it is open (stops the AI answering in it, lets go of what serves it).',
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^p[0-9a-f]{10}$' }, close: CLOSE } },
    positional: ['id'],
    run: async (ctx, i) => (await closing(ctx, i.id, i.close, false), projects.forgetProject(i.id), { id: i.id }),
  },
  {
    name: 'delete_project',
    writes: true,
    destructive: true,
    fr: 'FR1',
    description:
      "Delete a project (id from list_projects): its whole folder (compositions, media, version history, conversations, renders) goes to the computer's Trash (trash: false deletes it for good, where there is no Trash), and it leaves the list. Refused for the project this call runs in and for one the AI is answering in, unless close: true, which stops the AI's answer in it and closes it wherever it is open first; an agent never deletes the project its own turn works in. A project whose folder is gone already only leaves the list. Returns the project and whether it went to the Trash.",
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', pattern: '^p[0-9a-f]{10}$' },
        trash: { type: 'boolean', default: true, description: "Move it to the computer's Trash (default); false deletes it for good" },
        close: CLOSE,
      },
    },
    positional: ['id'],
    run: async (ctx, i) => {
      await closing(ctx, i.id, i.close, true);
      return projects.deleteProject(i.id, i.trash ?? true, toTrash);
    },
  },
];
