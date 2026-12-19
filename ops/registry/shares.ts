// Public read-only links to cloud projects (ops/cloud-share.ts, hub/shares.ts, docs/decisions/hub.md#public-shares). Part
// of the operation registry (DP6), listed with the cloud operations. The person's own account: only they run these
// (agent/toolset.ts STUDIO_ONLY).
import { rpcOperation, type Operation } from '../operation.ts';
import * as shares from '../cloud-share.ts';
import { reportTo } from '../download.ts';
import { projectE2ee } from '../seal.ts';
import { bindingOf } from '../cloud.ts';

export const SHARE_OPERATIONS: Operation[] = [
  rpcOperation('cloud_share_info', {
    openWorld: true,
    fr: 'FR1',
    description:
      "This project's public link: whether it is shared, its url, what it shows (include), whether copies are allowed, its state (live; paused while its owner's plan or organization's policy does not allow it; taken_down by MOGA with a reason), views, and whether its space may share now (allowed, else reason plan or policy). Needs hub_sign_in.",
    run: (ctx, i) => shares.shareInfo(ctx.project.dir, i.id),
  }),
  rpcOperation('cloud_share', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Share this cloud project publicly, or change what its link shows: a read-only link (url) anyone opens in a browser without an account, showing the project as it is now (its live-synced room, else its newest cloud save), as a view link in Figma does. Its work always; chats, version history, documents and feedback only when named in include. Plus, Pro and Studio only (the trial too); an organization's project only when its policy allows (hub_org_share_policy). The token stays the same as options change; cloud_share_reset makes a new one. Save the project to the cloud first (cloud_save).",
    run: (ctx, i) => {
      // a link's visitors hold no key: an end-to-end encrypted project's media would not open (ops/seal.ts); named by
      // its own cloud id (the start screen's cloud list) it is the same project
      if ((!i.id || i.id === bindingOf(ctx.project.dir)?.project) && projectE2ee(ctx.project.dir))
        throw new Error('this project is end-to-end encrypted, so a public link could not show its media: turn that off first (e2ee_project { on: false })');
      return shares.share(ctx.project.dir, { include: i.include, allow_copy: i.allow_copy, allow_download: i.allow_download, start: i.start, id: i.id });
    },
  }),
  rpcOperation('cloud_unshare', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Stop sharing this cloud project: its public link stops opening at once. Anyone who may work on the project may stop it, whatever the organization's policy.",
    run: (ctx, i) => shares.unshare(ctx.project.dir, i.id),
  }),
  rpcOperation('cloud_share_reset', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description: "Give this cloud project's public link a new token: the old link stops opening, the new one shows the same.",
    run: (ctx, i) => shares.resetShare(ctx.project.dir, i.id),
  }),
  rpcOperation('share_open', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Open someone's public link (https://app.trymoga.app/s/sh_…, or its token) as a view-only project on this computer: what the link shows now, nothing else. No account needed. Nothing in it can be changed (every changing operation refuses); copy_shared copies it into your own cloud to work on it. name names the folder.",
    positional: ['link'],
    run: (ctx, i) => shares.shareOpen(i.link, { ...reportTo(ctx), progress: ctx.progress, name: i.name, later: i.later }),
  }),
  rpcOperation('copy_shared', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Copy a public link's project into your own cloud as a new project of yours: exactly what the link shows now (its work, and the chats, history, documents or feedback it includes), counted against your space's storage. The copy no longer follows the original; its moga.json remembers where it came from. Only when its owner allows copies; needs hub_sign_in. space puts it in an organization (org_…) instead of your own space.",
    positional: ['link'],
    run: (ctx, i) => shares.copyShared(i.link, { ...reportTo(ctx), progress: ctx.progress, name: i.name, space: i.space, later: i.later }),
  }),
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
