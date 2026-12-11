// Cloud renders: a render's video sent to a cloud space, so the person downloads it on any computer instead of an agent
// passing the file through a chat (ops/cloud-renders.ts, docs/decisions/hub.md#cloud-renders). Part of the operation
// registry (DP6): registry/cloud.ts lists these with the other cloud operations.
import type { Operation } from '../operation.ts';
import * as renders from '../cloud-renders.ts';
import { reportTo } from '../download.ts';

/** The cloud renders are the account's, not a project's: listed, linked and deleted outside a project too. */
export const RENDER_ANYWHERE = ['cloud_renders', 'cloud_render_link', 'cloud_render_delete'];

export const RENDER_OPERATIONS: Operation[] = [
  {
    name: 'cloud_render',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Send a video a render wrote (out/… .mp4, .webm, .mov, .gif or .png) to your cloud space as a cloud render, so the person downloads it on any computer instead of you passing the file through a chat: render first, then cloud_render its out, and hand the person the url it answers (a download link good for a day, or hours; cloud_render_link makes another). It counts toward the space's quota and is refused before anything is sent when it does not fit (delete a cloud render or a cloud project first). Only the chunks the cloud lacks are sent. name: the file name it downloads as (default: the file's); composition: the composition it was rendered from, shown beside it; space: one of your organizations (hub_orgs) instead of your own. Needs hub_sign_in.",
    input: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', description: 'The video, relative to the project (out/<name>.mp4) or absolute' },
        name: { type: 'string', maxLength: 120 },
        composition: { type: 'string' },
        space: { type: 'string', description: 'An organization (org_…)' },
        hours: { type: 'integer', minimum: 1, maximum: 720, description: 'How long the link works, in hours (default 24; up to 30 days)' },
      },
    },
    positional: ['file'],
    run: (ctx, i) =>
      renders.uploadRender(ctx.project.dir, i.file, {
        ...reportTo(ctx),
        progress: ctx.progress,
        name: i.name,
        composition: i.composition,
        space: i.space,
        hours: i.hours,
        // the Studio's own press is the person's; anything an agent runs (MCP, the CLI, MOGA's own agent) is the agent's
        by: ctx.surface === 'http' && !ctx.by ? 'person' : 'agent',
      }),
  },
  {
    name: 'cloud_renders',
    openWorld: true,
    fr: 'FR1',
    description:
      'Your cloud renders: the videos sent to your cloud space with cloud_render, newest first (id, name, size, type, the project and composition they came from, by: person or agent, state: uploading or ready), with used and quota (bytes) for the space. space: one of your organizations. Needs hub_sign_in.',
    input: { type: 'object', properties: { space: { type: 'string', description: 'An organization (org_…)' } } },
    run: (_ctx, i) => renders.cloudRenders(i.space),
  },
  {
    name: 'cloud_render_link',
    openWorld: true,
    fr: 'FR1',
    description:
      'A link that downloads one of your cloud renders in any browser, with no sign-in, until it lapses (url, expires): hand it to the person, or to whoever they send it to. hours: how long it works, 1 to 720 (30 days), default 24. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        space: { type: 'string' },
        hours: { type: 'integer', minimum: 1, maximum: 720, description: 'How long the link works, in hours (default 24; up to 30 days)' },
      },
    },
    positional: ['id'],
    run: (_ctx, i) => renders.renderLink(i.id, i.space, i.hours),
  },
  {
    name: 'cloud_render_delete',
    writes: true,
    destructive: true,
    openWorld: true,
    fr: 'FR1',
    description: 'Delete one of your cloud renders for good: its space comes back to your quota, and its download links stop working. Needs hub_sign_in.',
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, space: { type: 'string' } } },
    positional: ['id'],
    run: (_ctx, i) => renders.deleteRender(i.id, i.space),
  },
];
