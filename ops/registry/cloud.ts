// Whole projects on MOGA Hub: private cloud saves (save, pull, open, delete) and auto sync. A project goes public as a
// package of kind project (registry/project-packages.ts). Part of the operation registry (DP6): registry/packages.ts
// lists these right after the package and Hub operations, so they sit together on every surface.
import { rpcOperation, type Operation } from '../operation.ts';
import * as cloud from '../cloud.ts';
import { RENDER_ANYWHERE, RENDER_OPERATIONS } from './cloud-renders.ts';
import { studioPage } from '../studio-page.ts';
import * as sync from '../cloud-sync.ts';
import { syncOverview } from '../sync-state.ts';
import * as live from '../live-sync.ts';
import { reportTo } from '../download.ts';
import { ORG_OPERATIONS } from './orgs.ts';
import { SHARE_OPERATIONS } from './shares.ts';
import { E2EE_OPERATIONS } from './e2ee.ts';
import { listProjects, openProject } from '../projects.ts';
import { comparison, checkProperty } from './presence.ts';
import { attributeSchema, comparisonSchema, placeLinks, WEB_APP, type Place } from '../../core/place-link.ts';

/** The account and the cloud projects it keeps run outside a project too: an agent signs the person in before it has one.
 * So does setting a person's plan (staff), which has nothing to do with a project. */
export const ACCOUNT_ANYWHERE = [
  'hub_sign_in',
  'hub_sign_in_check',
  'hub_sign_out',
  'hub_me',
  'cloud_projects',
  'cloud_open',
  'e2ee_status',
  'e2ee_setup',
  'e2ee_unlock',
  'hub_plan',
  'hub_org_ending',
  'hub_org_give',
  'hub_payments',
  ...RENDER_ANYWHERE,
];

export const CLOUD_OPERATIONS: Operation[] = [
  {
    name: 'link',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'For a TSX mapping give composition, element and attr. For 2–4 saved versions give only compare and optional t: it answers the versions it pinned (compare), which chat replays; files a chat turn wrote so far are saved first. A link that opens this project in MOGA at a place in it, to hand the person when they should look at something (a change to check, a composition): browser opens it in the browser on this computer (the page `moga serve` serves; answered only to an agent outside MOGA, while no desktop app serves it: hand over this one when it is there; it holds the key of the MOGA here, so it is for the person here and not for a file or a message to others), desktop in the MOGA app on this computer (moga://), web in the browser on any computer the person signs in on (only for a project saved to the cloud: cloud_save). composition or reference: the tab in front; diff: a version (the commit an edit answered) shows that change before and after, or from..to two versions; t: where the playhead stands, in seconds. From an agent outside MOGA the browser and web links open a page for looking at the film and commenting on it (the preview with its rail at the right, no chat with the agent in MOGA): the comments come back through wait_feedback; give mode studio when they want to edit by hand, for the whole Studio. The project is remembered as opened, so the app finds it.',
    input: {
      type: 'object',
      properties: {
        composition: { type: 'string' },
        reference: { type: 'string', description: 'A reference video, by its path' },
        element: { type: 'string', minLength: 1, maxLength: 512, description: 'TSX element id or node path' },
        attr: attributeSchema,
        compare: comparisonSchema,
        diff: { type: 'string', description: 'A version (commit), or <from>..<to>' },
        t: { type: 'number', description: 'Seconds' },
        mode: {
          type: 'string',
          enum: ['review', 'studio'],
          description: 'What the page opens as, from an agent outside MOGA: review (the default), the preview and comments; studio, every panel',
        },
      },
    },
    run: (ctx, i) => {
      if (i.compare && Object.keys(i).some((k) => k !== 'compare' && k !== 't' && k !== 'mode')) throw Error('Give compare with only an optional t and mode');
      checkProperty(ctx.project, i);
      const compare = i.compare ? comparison(ctx.project, i.compare) : undefined;
      if (compare?.some((v) => v.version === 'now')) throw Error('Save each version before sharing a comparison');
      const diff = typeof i.diff === 'string' && i.diff ? i.diff.split('..') : null;
      const place: Place = {
        compare,
        element: i.element,
        attr: i.attr,
        project: cloud.bindingOf(ctx.project.dir)?.project,
        local: openProject(ctx.project.dir).id,
        tab: i.composition ? { kind: 'composition', name: String(i.composition) } : i.reference ? { kind: 'reference', name: String(i.reference) } : undefined,
        diff: diff ? (diff.length > 1 ? { from: diff[0]!, to: diff[1]! } : { to: diff[0]! }) : undefined,
        t: typeof i.t === 'number' ? i.t : undefined,
        outside: ctx.surface === 'mcp' && !ctx.by,
        mode: i.mode === 'studio' ? 'studio' : undefined,
      };
      // a comparison answers the versions it pinned (a saved composition's, a branch's head) beside its links, so a
      // conversation keeps them with the call and reopens exactly those (studio/features/call-touches.ts comparisonsOf)
      // ctx.by: an agent answering in one of MOGA's own conversations. Its person is in the Studio already, and what it
      // says is kept in the project and synced to others, where this computer's key must not go
      const page = ctx.by ? undefined : studioPage();
      return { ...placeLinks(place, process.env.MOGA_WEB_URL || WEB_APP, page), ...(compare ? { compare } : {}) };
    },
  },
  rpcOperation('cloud_save', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Save this whole project to the cloud (MOGA Hub): a snapshot only you see and can open on any computer you sign in on (cloud_open). Only files the cloud lacks are sent, so footage already saved is not sent again. Left out: out/, .git, node_modules, .env files; references and codebases linked from elsewhere on this computer are listed in outside, not uploaded. Each account keeps up to its quota (used, quota in bytes). When another computer saved this project since this folder last matched the cloud, the save is refused: cloud_pull brings that save in (or opens it beside this one when both changed), or force saves anyway (the other save stays in the cloud's history). Saving is not publishing: hub_publish { whole_project: true } puts a project on the Marketplace. Needs hub_sign_in.",
    run: async (ctx, i) => {
      const r = await cloud.cloudSave(ctx.project.dir, ctx.project.name, { ...reportTo(ctx), progress: ctx.progress, force: i.force, space: i.space });
      // a project's first save makes it a cloud project, and every cloud project is live-synced: its room joined now,
      // in the host. The web version has no keepLive tick to find it later, so the rail said offline until a reload
      live.resumeLiveSync(ctx.project.dir);
      return r;
    },
  }),
  rpcOperation('cloud_pull', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Bring this project's newest cloud save (from another computer) into this folder. When nothing changed here since the folder last matched the cloud (or only to just what the cloud has), the changed files are written and removed ones removed (updated, removed). When both changed, nothing here changes: the cloud's newest is opened as another project beside this one (conflict, opened: its id), to compare and keep what you want. current: nothing new. Needs hub_sign_in.",
    mutates: true,
    run: (ctx) => cloud.cloudPull(ctx.project.dir, { ...reportTo(ctx), progress: ctx.progress }),
  }),
  rpcOperation('cloud_sync_status', {
    fr: 'FR1',
    description:
      "Whether auto sync is on for this computer (auto) and you are signed in (signedIn), this project's cloud project and the snapshot it last matched, and its last sync (last: state current, saved, pulled, conflict or error, at, theirs: the other computer's newer save when both changed, error), and whether a sync of it is running now (syncing). With auto on, MOGA saves each project it works on to the cloud when it changes and takes in another computer's saves when nothing changed here; when both changed it stops and records a conflict, settled by cloud_pull (opens the cloud's beside this one) or cloud_save force (keeps this one). In the web version only, local says what of the project is kept in the browser's storage: state stored (all of it), pending (writes still in progress), unsaved (storage, full, refused some writes, so they are only in this tab: files, this project's, relative to it; elsewhere, how many in other projects or the MOGA home) or memory (the tab could not open browser storage at its start and stores nothing this visit; why: the error's name); lost lists the projects the browser cleared, since the last visit or under the open tab, each {name, room?: its cloud project, which still has it; maybeOpen?: cleared while this tab was open, so another tab of this site may still have it open and save it again}.",
    run: (ctx) => sync.syncStatus(ctx.project.dir),
  }),
  {
    name: 'sync_state',
    fr: 'FR1',
    description:
      "Whether this project's changes reached the cloud, for an agent to read before it says so (#2051): state, one word (local, signed-out, conflict, deleted, elsewhere, error, read-only, offline, paused, joining, moving, full, held, locked, unconfirmed, pending, review, synced); review: local paths to files whose writer could not be verified after an interrupted request, kept for the person to inspect before restoring; pending: files saved here and not sent yet; locked: media of an end-to-end encrypted project that waits, unsent, for this device to be unlocked (e2ee_unlock); unconfirmed: files of a change sent whose answer is not heard yet (checked with the room on reconnect, never sent twice); held: files not whole here, with why; moving: media going up or down; error: a code, or other; overwritten: values one device's edits replaced on another; dropped: edits that had no place left (another device deleted or moved what they changed; files copied under .moga/dropped/); undoSkipped: the latest 20 undos and redos since this copy started that did not take because another device had changed those values since (the same list on every read, not new each time), each {file, at?: the element's path of ids or a JSON path}, their values still in the version history; next: what the person can do, or that nothing is needed. Relative project paths only, no device names or error text. It only reads: every action it names is the person's.",
    input: { type: 'object', properties: {} },
    run: (ctx) => syncOverview(sync.syncStatus(ctx.project.dir)),
  },
  rpcOperation('set_cloud_sync', {
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Turn auto sync on or off for this computer (kept in the MOGA home; the app, the command line and agents follow it): every project MOGA works on is kept in step with its cloud save by saving and taking in whole snapshots, so you can carry on from another computer. A cloud project the app or `moga serve` has open is live-synced instead (live_sync), always. Only the person's own answer sets it. Needs hub_sign_in to do anything.",
    positional: ['auto'],
    run: (_ctx, i) => sync.setAutoSync({ auto: i.auto }),
  }),
  rpcOperation('live_sync', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Live sync for this project (docs/decisions/sync.md): every cloud project is live-synced, as a Figma file is, with no switch: every copy of it that is open, in another browser tab or on another computer, edits one project through its room on MOGA Hub, and a change made in one shows in the others at once (as many devices at once as its owner's plan allows). on: true puts a project not yet in the cloud there (with progress; cloud_save) and syncs it from then on; opening it on another computer (cloud_open) joins the same room; room joins another copy's room instead, which makes this project that one. on: false is refused for a cloud project (keep a copy that was never saved to the cloud, or cloud_delete it). Answers its state (connecting, live, offline, error, off), the room and its revision; joining: this copy is still getting the project. Only the person's own answer puts a project in the cloud. Needs hub_sign_in.",
    positional: ['on'],
    run: (ctx, i) => live.setLiveSync(ctx.project.dir, i.on, i.room, { ...reportTo(ctx), progress: ctx.progress, fresh: i.fresh }),
  }),
  rpcOperation('live_sync_restore', {
    writes: true,
    fr: 'FR1',
    description:
      "Put back the values overwritten when a copy came back online or two copies changed one value at once (docs/decisions/sync.md#offline): live_sync_status says over { n, by, mine } when edits made away overwrote newer values another device set meanwhile (mine: false), or another device's did that to this one's (mine: true), and lists every value the room keeps to put back under kept (id, file, path, by, replacedBy), for 30 days, after a restart and on any device. With no id this puts back exactly what over counts, one way only (over.ids, and any it said that the room did not keep); id or ids puts back those. A keyframe curve brings back only its own stretches, keeping the other side's elsewhere. This writes them back as an edit here, which syncs like any other. Answers the files written.",
    run: (ctx, i) => live.restoreOverwritten(ctx.project.dir, i.ids ?? i.id),
  }),
  rpcOperation('live_sync_seen', {
    writes: true,
    fr: 'FR1',
    description:
      "The person saw that this project's cloud project was deleted (live_sync_status says off with deleted): it becomes a project of this computer like any other, and the status no longer says deleted. Answers the folder's link (local, joining, live, viewing, leaving, left; ops/project-link.ts).",
    run: (ctx) => live.seenLeft(ctx.project.dir),
  }),
  rpcOperation('live_sync_reconnect', {
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'After sync/copy_busy, close the other process syncing this copy: it asks again by itself, and this asks at once. Start live sync asking the room again after it stopped: a project offline for 10 minutes stops reconnecting on its own (live_sync_status says paused), so a Hub that cannot be reached costs nothing; and a copy the room turned away (state error, code sync/access_ended: the person was let go of the organization) asks again at once, for when the person was added back (it also asks again by itself, at most every 10 minutes). Edits made meanwhile stay here and sync once it is let in. Answers the status.',
    run: (ctx) => live.reconnectLiveSync(ctx.project.dir),
  }),
  {
    name: 'live_sync_status',
    fr: 'FR1',
    description:
      "How this project's live sync is doing: off, or its room, state (connecting, live, offline, error) and revision; joining while this copy is still getting the project. dropped counts edits made here that had no place left (another device deleted or renamed what they changed, mostly while this one was offline), and aside names the files they were in, copied as they were here under .moga/dropped/<rev>/ (not synced); undoSkipped names the latest undos and redos the room skipped because another device had written those values since ({file, at?, rev}; not counted in dropped, nothing kept aside: the values are in the version history); over and kept say which values one device's edits replaced on another (live_sync_restore puts them back).",
    input: { type: 'object', properties: {} },
    run: (ctx) => live.liveSyncStatus(ctx.project.dir),
  },
  rpcOperation('cloud_sync', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Sync this project with its cloud save now, as auto sync does: save it when it changed here (the first sync makes its cloud project), take in another computer's newer save when nothing changed here, and when both changed change nothing and answer state: conflict (see cloud_sync_status). Answers state: current, saved, pulled, conflict, error or signed-out. Needs hub_sign_in.",
    run: (ctx) => sync.syncNow(ctx.project.dir),
  }),
  rpcOperation('cloud_projects', {
    openWorld: true,
    fr: 'FR1',
    description:
      'Your projects in the cloud: id, name, public (whether a snapshot is published, with title, license and opens), latest (the newest snapshot) and latestSize, updated, and dir when it is on this computer; with used and quota (bytes) for the whole account; space: one of your organizations (hub_orgs), or all for yours and theirs together. Open one here with cloud_open <id>. Needs hub_sign_in.',
    run: (_ctx, i) => cloud.cloudProjects(i.space),
  }),
  rpcOperation('cloud_open', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Open a project from MOGA Hub on this computer, as a new project under the MOGA home: one of your cloud projects (its newest snapshot, or snapshot; saving it saves to that cloud project) or a project someone made public before projects were packages, by its id, as a copy that is yours from then on, its moga.json remembering where it came from and its license. Downloads show progress, survive a dropped connection and are checked file by file. name names the folder. Returns the project; open it in the Studio by its id.',
    positional: ['id'],
    run: (ctx, i) => cloud.cloudOpen(i.id, { ...reportTo(ctx), progress: ctx.progress, snapshot: i.snapshot, name: i.name, later: i.later }),
  }),
  rpcOperation('cloud_delete', {
    writes: true,
    destructive: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Delete one of your cloud projects for good: its snapshots and media, and its public page if it has one; its space comes back to your quota. Folders on any computer stay as they are and sync no more (a copy open here stops live sync). Needs hub_sign_in.',
    positional: ['id'],
    // every folder here that syncs it is leaving while the Hub deletes it, then local (ops/project-link.ts)
    run: (ctx, i) =>
      live.leaveCloud(i.id, [ctx.project.dir, ...listProjects().flatMap((e) => (e.missing ? [] : [e.dir]))], () => cloud.deleteCloudProject(i.id)),
  }),
  ...RENDER_OPERATIONS,
  ...ORG_OPERATIONS,
  ...SHARE_OPERATIONS,
  ...E2EE_OPERATIONS,
];
