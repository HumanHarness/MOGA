// Making and keeping projects (FR1): new_project, which makes a new project with its main composition (made by
// new_composition, as any composition is), and what the Home's menu on a project does to it: rename it, copy it, move
// it to another folder, take it off the list, delete it (the last three closing it first wherever it is open, with
// close), project_cover, the picture its card shows, and project_settings, the open project's name and about. Part of the
// operation registry (DP6): ops/registry.ts lists them in OPERATIONS at their place, so the order every surface shows
// stays the same.
import { convertOnOpen } from './convert-project.ts';
import { lookOf, type Look } from '../input-look.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { rpcOperation, runOperation, runRpcOperation, type Operation } from '../operation.ts';
import { Project as ProjectDir, type CoverChoice } from '../project.ts';
import { stillOf } from '../media-read.ts';
import * as projects from '../projects.ts';
import { toTrash } from '../trash.ts';
import { reportTo } from '../download.ts';
import { fetchFromHub } from '../hub.ts';
import { openProjectPackage } from '../project-package.ts';
import { exclusive } from '../history.ts';
import { tsxNames } from '../tsx-list.ts';
import { range } from './inputs.ts';
import { log } from '../../core/log.ts';
import { thumbOf } from '../thumb.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import { sendCover } from '../cloud.ts';
import { colourAt } from '../media-ids.ts';
import { mayWrite } from '../live-sync.ts';
import { changePageDomains, pageDomainsSeen } from '../page-domains.ts';
import { stopTurnsIn, workingIn } from '../../agent/working.ts';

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
/** A picture, or a video's frame at t seconds, as a cover: 1280 wide at most, its own shape (the card crops it). */
async function fileCover(file: string, t: number, to: string, look?: Look) {
  let png: Uint8Array;
  try {
    png = await stillOf({ file }, { at: t, width: 1280, format: 'png', look });
  } catch (e) {
    throw new Error(`could not take a picture of ${path.basename(file)}: ${(e as Error).message}`);
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, png);
}

/** The picture a project's card on the Home shows: a still of one composition, or the file picked. */
export const project_cover = rpcOperation('project_cover', {
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "Make this project's cover, the picture its card on the Home shows (list_projects gives its file as cover: a 640-pixel WebP, beside the whole PNG out/cover/cover.png): a still of composition at t. Without composition, what set_cover picked (a composition's frame, or a picture or a video's frame kept with the project), else main (or the first composition) at 40% of the way through. Kept as a library cover is, so asking again draws nothing until what that frame shows changes. Returns what it shows (composition and t, or media), the file, and cloud: true when the project is in the cloud and its card there took the new picture.",
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    const names = tsxNames(ctx.project);
    // picked by hand, while what it names is still there
    const picked = i.composition === undefined ? ctx.project.config.cover : undefined;
    const whole = path.join(dir, projects.COVER_FILE);
    fs.mkdirSync(path.dirname(whole), { recursive: true });
    // beside the whole picture (what the cloud project takes), the card's, shrunk (what the Home shows)
    const card = async () => {
      fs.writeFileSync(path.join(dir, projects.COVER_CARD), await thumbOf(fs.readFileSync(whole), projects.COVER_CARD_WIDTH));
      return { cover: projects.COVER_CARD, ...((await sendCover(dir).catch(() => false)) ? { cloud: true as const } : {}) };
    };
    if (picked && 'media' in picked && fs.existsSync(path.resolve(dir, picked.media))) {
      await fileCover(path.resolve(dir, picked.media), picked.t ?? 0, whole, await lookOf(dir, colourAt(dir, picked.media)));
      return { media: picked.media, ...(picked.t ? { t: picked.t } : {}), ...(await card()) };
    }
    const chosen = picked && 'composition' in picked && names.includes(picked.composition) ? picked : undefined;
    const composition = i.composition ?? chosen?.composition ?? (names.includes('main') ? 'main' : names[0]);
    if (!composition) throw new Error('this project has no composition yet: nothing to make a cover of');
    const t = i.t ?? chosen?.t ?? `${Math.floor(range(ctx, { composition }).frames * 0.4)}f`;
    const [still] = (await runOperation('still', { composition, t: [t], cover: true }, ctx)) as { file: string; t: number }[];
    fs.copyFileSync(path.join(dir, still!.file), whole);
    // a project in the cloud: its card there shows the new picture too (offline, it goes with the next save)
    return { composition, t, ...(await card()) };
  },
});

/** Picks what the project's cover shows, as Figma's Set as thumbnail does, and makes it (project_cover). */
export const set_cover = rpcOperation('set_cover', {
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "Pick what this project's cover shows, the picture its card on the Home (and in the cloud) shows, and make it: a composition's frame at t (default 40% of the way through), or a picture or a video kept with the project (media: its path, as media/shot.mp4; t: the video's second). clear goes back to the default, main (or the first composition) at 40%. Kept in moga.json (cover), so the cover made again later shows the same. Returns project_cover's answer.",
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    let choice: CoverChoice | undefined;
    if (!i.clear) {
      if (i.composition && i.media) throw new Error('a cover shows a composition or a file, not both');
      if (i.composition) {
        if (!tsxNames(ctx.project).includes(i.composition)) throw new Error(`there is no composition "${i.composition}"`);
        choice = { composition: i.composition, ...(i.t !== undefined ? { t: i.t } : {}) };
      } else if (i.media) {
        const file = path.resolve(dir, i.media);
        if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) throw new Error(`there is no file "${i.media}" in this project`);
        if (i.t !== undefined && typeof i.t !== 'number') throw new Error("a video's t is in seconds");
        choice = { media: path.relative(dir, file).split(path.sep).join('/'), ...(i.t ? { t: i.t } : {}) };
      } else throw new Error('name a composition or a media file, or clear');
    }
    await exclusive(ctx.project, () => {
      const cfg = path.join(dir, 'moga.json');
      const { cover: _old, ...m } = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8')) : ({} as Record<string, unknown>);
      writeFileAtomic(cfg, JSON.stringify(choice ? { ...m, cover: choice } : m, null, 2) + '\n');
    });
    return runRpcOperation('project_cover', {}, ctx);
  },
});

/** The open project's settings, as its 工程 menu's 工程设置… shows them: its name and its about (a few lines on what it
 * is for), kept in its moga.json. Without a field, says what they are. */
export const project_settings = rpcOperation('project_settings', {
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    'The settings of the project this call runs in, kept in its moga.json: name (what the start screen and its windows show; its folder and id stay) and about (a few lines on what the project is for; publishing it as a project package starts its description from them; an empty string clears it). Without either, says what they are. Returns { name, about, lang (the language its documents are written in), dir }.',
  run: async (ctx, i) => {
    const f = path.join(ctx.project.dir, 'moga.json');
    const name = i.name?.trim();
    const about = i.about?.trim();
    if (i.name !== undefined && !name) throw new Error('a project needs a name');
    if (name !== undefined || about !== undefined) {
      await exclusive(ctx.project, () => {
        const { about: was, ...m } = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : ({} as Record<string, unknown>);
        const kept = about ?? was;
        writeFileAtomic(f, JSON.stringify({ ...m, ...(name ? { name } : {}), ...(kept ? { about: kept } : {}) }, null, 2) + '\n');
      });
    }
    const c = ctx.project.config;
    return { name: ctx.project.name, about: c.about ?? '', lang: ctx.project.sourceLang, dir: ctx.project.dir };
  },
});

/** The web domains the project's `<Html>` pages may read files from (page-domains.ts). */
export const page_domains = rpcOperation('page_domains', {
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "The web domains the <Html> pages of the project this call runs in may read files from, kept in its moga.json (pageDomains). A page reads its project's own files and https files at these domains only; anything else fails and names the domain. add and remove take domains (cdn.example.com, or an https address there); a subdomain is a domain of its own. Add one only when the person trusts it: whoever opens the project is shown the list. Without either, says what they are. Returns { domains, unseen (those not shown to the person on this device yet) }.",
  run: async (ctx, i) => {
    if (i.add?.length || i.remove?.length) mayWrite(ctx.project);
    return changePageDomains(ctx.project, i);
  },
});
export const page_domains_seen = rpcOperation('page_domains_seen', {
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "Remember on this device that the person was shown these domains the project's pages may read from (page_domains), so the Studio does not show them again. The project does not change. Returns what page_domains returns.",
  run: async (ctx, i) => pageDomainsSeen(ctx.project.dir, i.domains),
});

/** The ones that work on the project the call runs in, so they wait for one to be picked. */
export const IN_PROJECT = [project_cover, set_cover, project_settings, page_domains, page_domains_seen];

export const PROJECT_OPERATIONS: Operation[] = [
  rpcOperation('new_project', {
    writes: true,
    fr: 'FR1',
    description:
      "Make a project: a new one (moga.json, compositions/, assets/, media/) holding its main composition `main` (1920×1080, 30 fps, 10 s, no element yet; titled in lang). In dir, or a folder named after it in the MOGA home. MOGA's sample project is not made here: it is the official project package @moga/sample (Chinese) or @moga/sample-en, opened with open_sample. Returns its id and its composition.",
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
  }),
  rpcOperation('open_sample', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Open MOGA's sample project, a short film with pictures, footage and music, for a person to try things on: the official package from the Marketplace, copied into dir or the MOGA home. A copy already on this computer opens again with the person's changes (the one at dir, when dir is given). Returns the project and its compositions by name (films).",
    // the download, before anything is written; none when a copy is here already
    prepare: async (ctx, i) => {
      const from = projects.samplePackage(i.lang);
      const at = i.dir ? path.resolve(i.dir) : undefined;
      const here = projects.listProjects().find((p) => p.from?.package === from && !p.missing && (!at || p.dir === at));
      return { here: here?.dir, got: here ? null : await fetchFromHub({ dir: at ?? projects.home() }, from, reportTo(ctx)) };
    },
    run: async (ctx, i, { here, got }) => {
      const p = got ? openProjectPackage(got.bytes, { url: got.url, name: projects.sampleName(i.lang), dir: i.dir }) : projects.openProject(here!);
      // one published or kept from before 1.0 is written as TSX here, as opening it in a window does
      const project = new ProjectDir(p.dir);
      await convertOnOpen({ ...ctx, project, outDir: path.join(p.dir, 'out'), opened: true }, runOperation, (m) =>
        log('info', 'project.open', { data: { message: m } }),
      );
      return { ...p, films: tsxNames(project) };
    },
  }),
  rpcOperation('rename_project', {
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'Rename a project (id from list_projects): the name in its moga.json, which the start screen and its windows show. Its folder stays where it is, so its id holds. Returns the project.',
    positional: ['id', 'name'],
    run: (_ctx, i) => projects.renameProject(i.id, i.name.trim()),
  }),
  rpcOperation('duplicate_project', {
    writes: true,
    fr: 'FR1',
    description:
      'Copy a project (id from list_projects) beside its folder as a project of its own named name (its folder, all but out/: renders are made again), and list it as opened now. The copy is its own: changing it never changes the original. Returns the copy.',
    positional: ['id', 'name'],
    run: (_ctx, i) => projects.duplicateProject(i.id, i.name.trim()),
  }),
  rpcOperation('move_project', {
    writes: true,
    fr: 'FR1',
    description:
      "Move a project (id from list_projects) into another folder on this computer: one of the indexed folders the Home lists, or any folder. Its folder moves whole and keeps its name there (-2, -3… if taken); it stays at its place in the list, and stays bound to its cloud project and its live-sync room. Its id follows its folder, so it changes: the answer is the project at its new place, with was (its old id). Refused for the project this call runs in and for one the AI is answering in, unless close: true, which stops the AI's answer in it and closes it wherever it is open first. To keep a project in the cloud or an organization instead, cloud_save and cloud_move.",
    positional: ['id', 'folder'],
    run: async (ctx, i) => {
      await closing(ctx, i.id, i.close, true);
      return projects.moveProject(i.id, i.folder);
    },
  }),
  rpcOperation('forget_project', {
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'Take a project (id from list_projects) off the list of projects; its folder stays as it is, and open_project lists it again. close: true closes it first wherever it is open (stops the AI answering in it, lets go of what serves it).',
    positional: ['id'],
    run: async (ctx, i) => (await closing(ctx, i.id, i.close, false), projects.forgetProject(i.id), { id: i.id }),
  }),
  rpcOperation('delete_project', {
    writes: true,
    destructive: true,
    fr: 'FR1',
    description:
      "Delete a project (id from list_projects): its whole folder (compositions, media, version history, conversations, renders) goes to the computer's Trash (trash: false deletes it for good, where there is no Trash), and it leaves the list. Refused for the project this call runs in and for one the AI is answering in, unless close: true, which stops the AI's answer in it and closes it wherever it is open first; an agent never deletes the project its own turn works in. A project whose folder is gone already only leaves the list. Returns the project and whether it went to the Trash.",
    positional: ['id'],
    run: async (ctx, i) => {
      await closing(ctx, i.id, i.close, true);
      return projects.deleteProject(i.id, i.trash ?? true, toTrash);
    },
  }),
  project_cover,
  set_cover,
  project_settings,
  page_domains,
  page_domains_seen,
];
