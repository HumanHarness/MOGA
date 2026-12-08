// Public read-only links to cloud projects (ops/cloud-share.ts, hub/shares.ts, docs/decisions/hub.md#public-shares). Part
// of the operation registry (DP6), listed with the cloud operations. The person's own account: only they run these
// (agent/toolset.ts STUDIO_ONLY).
import type { Operation } from '../operation.ts';
import * as shares from '../cloud-share.ts';
import { reportTo } from '../download.ts';
import { projectE2ee } from '../seal.ts';

const ID = { type: 'string', description: "A cloud project's id (cloud_projects), instead of this project's" };
const PARTS = {
  type: 'array',
  items: { type: 'string', enum: [...shares.SHARE_PARTS] },
  description:
    "What the link shows besides the work (compositions, assets, media, components, locales, taste, library filing), which it always shows: chats, history (the version history), documents (documents brought in), feedback (the library's feedback and judgements). Left out unless named. Renders (out/), golden frames, hidden files and the paths of this computer in moga.json are never shown.",
};

export const SHARE_OPERATIONS: Operation[] = [
  {
    name: 'cloud_share_info',
    openWorld: true,
    fr: 'FR1',
    description:
      "This project's public link: whether it is shared, its url, what it shows (include), whether copies are allowed, its state (live; paused while its owner's plan or organization's policy does not allow it; taken_down by MOGA with a reason), views, and whether its space may share now (allowed, else reason plan or policy). Needs hub_sign_in.",
    input: { type: 'object', properties: { id: ID } },
    run: (ctx, i) => shares.shareInfo(ctx.project.dir, i.id),
  },
  {
    name: 'cloud_share',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Share this cloud project publicly, or change what its link shows: a read-only link (url) anyone opens in a browser without an account, showing the project as it is now (its live-synced room, else its newest cloud save), as a view link in Figma does. Its work always; chats, version history, documents and feedback only when named in include. Plus, Pro and Studio only (the trial too); an organization's project only when its policy allows (hub_org_share_policy). The token stays the same as options change; cloud_share_reset makes a new one. Save the project to the cloud first (cloud_save).",
    input: {
      type: 'object',
      properties: {
        include: PARTS,
        allow_copy: { type: 'boolean', description: 'Whether a signed-in visitor may copy it into their own cloud (default true)' },
        allow_download: {
          type: 'boolean',
          description: 'Whether a visitor may download the whole project, all its media included, as one .moga file (default false)',
        },
        start: { type: ['string', 'null'], description: 'The composition the link opens on (default: the first)' },
        id: ID,
      },
    },
    run: (ctx, i) => {
      // a link's visitors hold no key: an end-to-end encrypted project's media would not open (ops/seal.ts)
      if (!i.id && projectE2ee(ctx.project.dir))
        throw new Error('this project is end-to-end encrypted, so a public link could not show its media: turn that off first (e2ee_project { on: false })');
      return shares.share(ctx.project.dir, { include: i.include, allow_copy: i.allow_copy, allow_download: i.allow_download, start: i.start, id: i.id });
    },
  },
  {
    name: 'cloud_unshare',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Stop sharing this cloud project: its public link stops opening at once. Anyone who may work on the project may stop it, whatever the organization's policy.",
    input: { type: 'object', properties: { id: ID } },
    run: (ctx, i) => shares.unshare(ctx.project.dir, i.id),
  },
  {
    name: 'cloud_share_reset',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: "Give this cloud project's public link a new token: the old link stops opening, the new one shows the same.",
    input: { type: 'object', properties: { id: ID } },
    run: (ctx, i) => shares.resetShare(ctx.project.dir, i.id),
  },
  {
    name: 'share_open',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Open someone's public link (https://app.trymoga.app/s/sh_…, or its token) as a view-only project on this computer: what the link shows now, nothing else. No account needed. Nothing in it can be changed (every changing operation refuses); copy_shared copies it into your own cloud to work on it. name names the folder.",
    input: {
      type: 'object',
      required: ['link'],
      properties: {
        link: { type: 'string', description: 'The public link or its token (sh_…)' },
        name: { type: 'string', maxLength: 80 },
        later: { type: 'boolean', description: 'Open it before its large media files are in, and bring them with fetch_media' },
      },
    },
    positional: ['link'],
    run: (ctx, i) => shares.shareOpen(i.link, { ...reportTo(ctx), progress: ctx.progress, name: i.name, later: i.later }),
  },
  {
    name: 'copy_shared',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Copy a public link's project into your own cloud as a new project of yours: exactly what the link shows now (its work, and the chats, history, documents or feedback it includes), counted against your space's storage. The copy no longer follows the original; its moga.json remembers where it came from. Only when its owner allows copies; needs hub_sign_in. space puts it in an organization (org_…) instead of your own space.",
    input: {
      type: 'object',
      required: ['link'],
      properties: {
        link: { type: 'string', description: 'The public link or its token (sh_…)' },
        name: { type: 'string', maxLength: 80 },
        space: { type: 'string', description: 'An organization (org_…) to copy it into' },
        later: { type: 'boolean', description: 'Open it before its large media files are in, and bring them with fetch_media' },
      },
    },
    positional: ['link'],
    run: (ctx, i) => shares.copyShared(i.link, { ...reportTo(ctx), progress: ctx.progress, name: i.name, space: i.space, later: i.later }),
  },
  {
    name: 'hub_org_share_policy',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "An organization's policy for public links to its cloud projects: off (the default: its projects open only to its members), admins (only its admins and owner share them) or members (any member shares them). Without set, reads it; set changes it (its admins and owner). Tightening it pauses the links it no longer allows at once; loosening it again brings them back.",
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'The organization (org_…), from hub_orgs' },
        set: { type: 'string', enum: ['off', 'admins', 'members'] },
      },
    },
    positional: ['id', 'set'],
    run: (_ctx, i) => shares.sharePolicy(i.id, i.set),
  },
];
