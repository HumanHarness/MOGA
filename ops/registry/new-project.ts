// Making and keeping projects (FR1): new_project, which makes a new project with its main composition (made by
// new_composition, as any composition is), and what the Home's menu on a project does to it: rename it, copy it, move
// it to another folder, take it off the list, delete it (the last three closing it first wherever it is open, with
// close), project_cover, the picture its card shows, and project_settings, the open project's name and about. Part of the
// operation registry (DP6): ops/registry.ts lists them in OPERATIONS at their place, so the order every surface shows
// stays the same.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { runOperation, type Operation } from '../operation.ts';
import { Project as ProjectDir, type CoverChoice } from '../project.ts';
import { ffmpeg } from '../ffmpeg.ts';
import * as projects from '../projects.ts';
import { toTrash } from '../trash.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import { sendCover } from '../cloud.ts';
import { stopTurnsIn, workingIn } from '../../agent/working.ts';

const CLOSE = {
  type: 'boolean',
  default: false,
  description:
    'Close it first wherever it is open: stop the AI answering in it (as the stop button does) and let go of what serves it (its live updates, folder watches and renderer), so a Studio window on it goes back to the start screen or closes. Never the project an agent itself works in.',
} as const;

/** Before a project is deleted, moved or taken off the list: refused for the project an agent's own turn works in, which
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

/** The compositions of a project, by name. */
const compositionsOf = (dir: string) =>
  fs.existsSync(path.join(dir, 'compositions'))
    ? fs
        .readdirSync(path.join(dir, 'compositions'))
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .sort()
    : [];

/** A picture, or a video's frame at t seconds, as a cover: 1280 wide at most, its own shape (the card crops it). */
function fileCover(file: string, t: number, to: string) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const r = spawnSync(
    ffmpeg(),
    ['-v', 'error', '-y', ...(t > 0 ? ['-ss', String(t)] : []), '-i', file, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", to],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (r.status !== 0 || !fs.existsSync(to)) throw new Error(`could not take a picture of ${path.basename(file)}: ${String(r.stderr ?? '').trim()}`);
}

/** The picture a project's card on the Home shows: a still of one composition, in each theme; or the file picked. */
export const project_cover: Operation = {
  name: 'project_cover',
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "Make this project's cover, the picture its card on the Home shows (list_projects gives its files as cover): a still of composition at t, in light and dark, or only theme. Without composition, what set_cover picked (a composition's frame, or a picture or a video's frame kept with the project), else main (or the first composition) at 40% of the way through. Kept as a library cover is, so asking again draws nothing until what that frame shows changes. Returns what it shows (composition and t, or media), the files, and cloud: true when the project is in the cloud and its card there took the new light picture.",
  input: {
    type: 'object',
    properties: {
      composition: { type: 'string' },
      t: { type: ['number', 'string'], description: 'Seconds (2.5), frames ("80f") or beats ("4b")' },
      theme: { type: 'string', enum: ['light', 'dark'] },
    },
  },
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    const names = compositionsOf(dir);
    // picked by hand, while what it names is still there
    const picked = i.composition === undefined ? ctx.project.config.cover : undefined;
    const themes = i.theme ? [i.theme as 'light' | 'dark'] : (['light', 'dark'] as const);
    const cover: { light?: string; dark?: string } = {};
    const sent = async () => ((await sendCover(dir).catch(() => false)) ? { cloud: true } : {});
    if (picked && 'media' in picked && fs.existsSync(path.resolve(dir, picked.media))) {
      // a picture has no theme: the same in both
      const light = path.join(dir, projects.COVER_FILE('light'));
      fileCover(path.resolve(dir, picked.media), picked.t ?? 0, light);
      for (const theme of themes) {
        if (theme !== 'light') fs.copyFileSync(light, path.join(dir, projects.COVER_FILE(theme)));
        cover[theme] = projects.COVER_FILE(theme);
      }
      return { media: picked.media, ...(picked.t ? { t: picked.t } : {}), cover, ...(await sent()) };
    }
    const chosen = picked && 'composition' in picked && names.includes(picked.composition) ? picked : undefined;
    const composition = i.composition ?? chosen?.composition ?? (names.includes('main') ? 'main' : names[0]);
    if (!composition) throw new Error('this project has no composition yet: nothing to make a cover of');
    const t = i.t ?? chosen?.t ?? `${Math.floor(ctx.project.compiled({ composition }).frames * 0.4)}f`;
    for (const theme of themes) {
      const [still] = (await runOperation('still', { composition, t: [t], theme, cover: true }, ctx)) as { file: string; t: number }[];
      const to = projects.COVER_FILE(theme);
      fs.mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
      fs.copyFileSync(path.join(dir, still!.file), path.join(dir, to));
      cover[theme] = to;
    }
    // a project in the cloud: its card there shows the new picture too (offline, it goes with the next save)
    return { composition, t, cover, ...(await sent()) };
  },
};

/** Picks what the project's cover shows, as Figma's Set as thumbnail does, and makes it (project_cover). */
export const set_cover: Operation = {
  name: 'set_cover',
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "Pick what this project's cover shows, the picture its card on the Home (and in the cloud) shows, and make it: a composition's frame at t (default 40% of the way through), or a picture or a video kept with the project (media: its path, as media/shot.mp4; t: the video's second). clear goes back to the default, main (or the first composition) at 40%. Kept in moga.json (cover), so the cover made again later shows the same. Returns project_cover's answer.",
  input: {
    type: 'object',
    properties: {
      composition: { type: 'string' },
      media: { type: 'string', description: 'A picture or a video in the project, by its path (media/shot.mp4)' },
      t: { type: ['number', 'string'], description: 'A composition\'s: seconds (2.5), frames ("80f") or beats ("4b"); a video\'s: seconds' },
      clear: { type: 'boolean', description: 'Back to the default cover' },
    },
  },
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    let choice: CoverChoice | undefined;
    if (!i.clear) {
      if (i.composition && i.media) throw new Error('a cover shows a composition or a file, not both');
      if (i.composition) {
        if (!compositionsOf(dir).includes(i.composition)) throw new Error(`there is no composition "${i.composition}"`);
        choice = { composition: i.composition, ...(i.t !== undefined ? { t: i.t } : {}) };
      } else if (i.media) {
        const file = path.resolve(dir, i.media);
        if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) throw new Error(`there is no file "${i.media}" in this project`);
        if (i.t !== undefined && typeof i.t !== 'number') throw new Error("a video's t is in seconds");
        choice = { media: path.relative(dir, file).split(path.sep).join('/'), ...(i.t ? { t: i.t } : {}) };
      } else throw new Error('name a composition or a media file, or clear');
    }
    const cfg = path.join(dir, 'moga.json');
    const { cover: _old, ...m } = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8')) : ({} as Record<string, unknown>);
    fs.writeFileSync(cfg, JSON.stringify(choice ? { ...m, cover: choice } : m, null, 2) + '\n');
    return runOperation('project_cover', {}, ctx);
  },
};

/** The open project's settings, as its 工程 menu's 工程设置… shows them: its name and its about (a few lines on what it
 * is for), kept in its moga.json. Without a field, says what they are. */
export const project_settings: Operation = {
  name: 'project_settings',
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    'The settings of the project this call runs in, kept in its moga.json: name (what the start screen and its windows show; its folder and id stay) and about (a few lines on what the project is for; publishing it as a project package starts its description from them; an empty string clears it). Without either, says what they are. Returns { name, about, lang (the language its documents are written in), dir }.',
  input: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80 },
      about: { type: 'string', maxLength: 2000 },
    },
  },
  run: (ctx, i) => {
    const f = path.join(ctx.project.dir, 'moga.json');
    const name = typeof i.name === 'string' ? i.name.trim() : undefined;
    const about = typeof i.about === 'string' ? i.about.trim() : undefined;
    if (i.name !== undefined && !name) throw new Error('a project needs a name');
    if (name !== undefined || about !== undefined) {
      const { about: was, ...m } = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : ({} as Record<string, unknown>);
      const kept = about ?? was;
      writeFileAtomic(f, JSON.stringify({ ...m, ...(name ? { name } : {}), ...(kept ? { about: kept } : {}) }, null, 2) + '\n');
    }
    const c = ctx.project.config;
    return { name: ctx.project.name, about: c.about ?? '', lang: ctx.project.sourceLang, dir: ctx.project.dir };
  },
};

/** The ones that work on the project the call runs in, so they wait for one to be picked. */
export const IN_PROJECT = [project_cover, set_cover, project_settings];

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
    name: 'move_project',
    writes: true,
    fr: 'FR1',
    description:
      "Move a project (id from list_projects) into another folder on this computer: one of the indexed folders the Home lists, or any folder. Its folder moves whole and keeps its name there (-2, -3… if taken); it stays at its place in the list, and stays bound to its cloud project and its live-sync room. Its id follows its folder, so it changes: the answer is the project at its new place, with was (its old id). Refused for the project this call runs in and for one the AI is answering in, unless close: true, which stops the AI's answer in it and closes it wherever it is open first. To keep a project in the cloud or an organization instead, cloud_save and cloud_move.",
    input: {
      type: 'object',
      required: ['id', 'folder'],
      properties: {
        id: { type: 'string', pattern: '^p[0-9a-f]{10}$' },
        folder: { type: 'string', description: 'Absolute path of the folder to move it into' },
        close: CLOSE,
      },
    },
    positional: ['id', 'folder'],
    run: async (ctx, i) => {
      await closing(ctx, i.id, i.close, true);
      return projects.moveProject(i.id, i.folder);
    },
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
  project_cover,
  set_cover,
  project_settings,
];
