// Whole projects on MOGA Hub: private cloud saves (save, pull, open, delete) and public projects (search, publish,
// unpublish, cover). Part of the operation registry (DP6): registry/packages.ts lists these right after the
// package and Hub operations, so they sit together on every surface.
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import * as cloud from '../cloud.ts';
import * as sync from '../cloud-sync.ts';
import { reportTo } from '../download.ts';

export const CLOUD_OPERATIONS: Operation[] = [
  {
    name: 'cloud_save',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Save this whole project to the cloud (MOGA Hub): a snapshot only you see and can open on any computer you sign in on (cloud_open). Only files the cloud lacks are sent, so footage already saved is not sent again. Left out: out/, .git, node_modules, .env files; references and codebases linked from elsewhere on this computer are listed in outside, not uploaded. Each account keeps up to its quota (used, quota in bytes). When another computer saved this project since this folder last matched the cloud, the save is refused: cloud_pull brings that save in (or opens it beside this one when both changed), or force saves anyway (the other save stays in the cloud's history). Saving is not publishing: hub_publish_project makes a snapshot public. Needs hub_sign_in.",
    input: {
      type: 'object',
      properties: { force: { type: 'boolean', default: false, description: "Save even though another computer's save came in since" } },
    },
    run: (ctx, i) => cloud.cloudSave(ctx.project.dir, ctx.project.name, { ...reportTo(ctx), progress: ctx.progress, force: i.force }),
  },
  {
    name: 'cloud_pull',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Bring this project's newest cloud save (from another computer) into this folder. When nothing changed here since the folder last matched the cloud, the changed files are written and removed ones removed (updated, removed). When both changed, nothing here changes: the cloud's newest is opened as another project beside this one (conflict, opened: its id), to compare and keep what you want. current: nothing new. Needs hub_sign_in.",
    mutates: true,
    input: { type: 'object', properties: {} },
    run: (ctx) => cloud.cloudPull(ctx.project.dir, { ...reportTo(ctx), progress: ctx.progress }),
  },
  {
    name: 'cloud_sync_status',
    fr: 'FR1',
    description:
      "Whether auto sync is on for this computer (auto) and you are signed in (signedIn), this project's cloud project and the snapshot it last matched, and its last sync (last: state current, saved, pulled, conflict or error, at, theirs: the other computer's newer save when both changed, error), and whether a sync of it is running now (syncing). With auto on, MOGA saves each project it works on to the cloud when it changes and takes in another computer's saves when nothing changed here; when both changed it stops and records a conflict, settled by cloud_pull (opens the cloud's beside this one) or cloud_save force (keeps this one).",
    input: { type: 'object', properties: {} },
    run: (ctx) => sync.syncStatus(ctx.project.dir),
  },
  {
    name: 'set_cloud_sync',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Turn auto sync on or off for this computer (kept in the MOGA home; the app, the command line and agents follow it): every project MOGA works on is kept in step with its cloud save, so you can carry on from another computer. Only the person's own answer sets it. Needs hub_sign_in to do anything.",
    input: { type: 'object', required: ['auto'], properties: { auto: { type: 'boolean' } } },
    positional: ['auto'],
    run: (_ctx, i) => sync.setAutoSync(i.auto),
  },
  {
    name: 'cloud_sync',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Sync this project with its cloud save now, as auto sync does: save it when it changed here (the first sync makes its cloud project), take in another computer's newer save when nothing changed here, and when both changed change nothing and answer state: conflict (see cloud_sync_status). Answers state: current, saved, pulled, conflict, error or signed-out. Needs hub_sign_in.",
    input: { type: 'object', properties: {} },
    run: (ctx) => sync.syncNow(ctx.project.dir),
  },
  {
    name: 'cloud_projects',
    openWorld: true,
    fr: 'FR1',
    description:
      'Your projects in the cloud: id, name, public (whether a snapshot is published, with title, license and opens), latest (the newest snapshot) and latestSize, updated, and dir when it is on this computer; with used and quota (bytes) for the whole account. Open one here with cloud_open <id>. Needs hub_sign_in.',
    input: { type: 'object', properties: {} },
    run: () => cloud.cloudProjects(),
  },
  {
    name: 'cloud_open',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Open a project from MOGA Hub on this computer, as a new project under the MOGA home: one of your cloud projects (its newest snapshot, or snapshot; saving it saves to that cloud project) or anyone's public project (hub_projects) as a copy that is yours from then on, its moga.json remembering where it came from and its license. Downloads show progress, survive a dropped connection and are checked file by file. name names the folder. Returns the project; open it in the Studio by its id.",
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'The cloud project (pj…)' },
        snapshot: { type: 'string' },
        name: { type: 'string', maxLength: 80 },
        later: { type: 'boolean', description: "Someone else's project: open it before its large media files are in, and bring them with fetch_media" },
      },
    },
    positional: ['id'],
    run: (ctx, i) => cloud.cloudOpen(i.id, { ...reportTo(ctx), progress: ctx.progress, snapshot: i.snapshot, name: i.name, later: i.later }),
  },
  {
    name: 'cloud_delete',
    fr: 'FR1',
    description:
      'Delete one of your cloud projects for good: its snapshots, and its public page if it has one; its space comes back to your quota. Folders on any computer stay as they are. Needs hub_sign_in.',
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (_ctx, i) => cloud.deleteCloudProject(i.id),
  },
  {
    name: 'hub_projects',
    openWorld: true,
    fr: 'FR1',
    description:
      "Public projects on MOGA Hub, whole projects people chose to share (MOGA's own marked official): matching words in their title, description, tags or name, newest first; sort hot: most opened in the last 7 days, rising: opened more this week than the week before (at least 3), opens: most opened of all time. Each with title, description, tags, license, size and files of what opening it downloads, publisher, opens and cover. Open one as your own copy with cloud_open <id>.",
    input: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        sort: { type: 'string', enum: [...cloud.PROJECT_SORTS] },
        official: { type: 'boolean', description: "MOGA's own projects only" },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    positional: ['query'],
    run: (_ctx, i) => cloud.searchProjects(i.query ?? '', { sort: i.sort, official: i.official, limit: i.limit }),
  },
  {
    name: 'hub_project',
    openWorld: true,
    fr: 'FR1',
    description: 'A project on MOGA Hub by id: a public one as hub_projects lists it; one of yours also with its snapshots (id, size, files, public, created).',
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (_ctx, i) => cloud.projectInfo(i.id),
  },
  {
    name: 'hub_publish_project',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Make this whole project public on MOGA Hub, for anyone to find (hub_projects, the Studio's launch screen, trymoga.app/market) and open a copy of. Saves a public snapshot first: without chats/ (chats: true keeps them) and without the paths of this computer in moga.json. license: CC-BY-4.0, CC-BY-NC-4.0, CC0-1.0, or view-only (others may open it to learn from, not publish it again). rights: true confirms you may share everything in it, its footage, music, pictures and fonts included. Later cloud_save snapshots stay private until you publish again; hub_unpublish_project makes it private. A copy of someone's view-only project cannot be published; a copy of anyone's names them in its description. Needs hub_sign_in.",
    input: {
      type: 'object',
      required: ['license', 'rights'],
      properties: {
        title: { type: 'string', maxLength: 80 },
        description: { type: 'string', maxLength: 1900 },
        tags: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        license: { type: 'string', enum: [...cloud.LICENSES] },
        rights: { type: 'boolean' },
        chats: { type: 'boolean', default: false },
        cover_data: { type: 'string', description: "The card's cover: a PNG, JPEG or WebP picture in base64, up to 2 MB" },
      },
    },
    run: async (ctx, i) => {
      const card = await cloud.publishProject(ctx.project.dir, ctx.project.name, i as unknown as cloud.PublishInput, {
        ...reportTo(ctx),
        progress: ctx.progress,
      });
      return i.cover_data ? { ...card, cover: (await cloud.setProjectCover(card.id, new Uint8Array(Buffer.from(i.cover_data, 'base64')))).cover } : card;
    },
  },
  {
    name: 'hub_unpublish_project',
    openWorld: true,
    fr: 'FR1',
    description: 'Make one of your public projects private again: off the Hub for others; its cloud saves stay. id: the cloud project (cloud_projects).',
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (_ctx, i) => cloud.unpublishProject(i.id),
  },
  {
    name: 'hub_project_cover',
    openWorld: true,
    fr: 'FR1',
    description:
      "Set the cover on one of your public projects' cards: path (absolute, or relative to this project) of a PNG, JPEG or WebP picture up to 2 MB (16:9 looks best), or reset: true to show none.",
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, path: { type: 'string' }, reset: { type: 'boolean' } } },
    positional: ['id'],
    run: (ctx, i) => {
      if (i.reset) return cloud.setProjectCover(i.id, null);
      if (!i.path) throw new Error('give the picture (path), or reset: true');
      return cloud.setProjectCover(i.id, new Uint8Array(fs.readFileSync(path.resolve(ctx.project.dir, i.path))));
    },
  },
];
