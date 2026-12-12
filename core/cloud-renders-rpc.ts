// Cloud renders (docs/decisions/hub.md#cloud-renders) as the Home's 云端成品 and the exports panel use them: a video sent
// to one's cloud space, the list, a download link and a delete. The inputs the operation registry and the Studio's Hono
// client share, and what each answers.

const HOURS = { type: 'integer', minimum: 1, maximum: 720, description: 'How long the link works, in hours (default 24; up to 30 days)' } as const;

export const cloudRenderInputs = {
  cloud_render: {
    type: 'object',
    required: ['file'],
    properties: {
      file: { type: 'string', description: 'The video, relative to the project (out/<name>.mp4) or absolute' },
      name: { type: 'string', maxLength: 120 },
      composition: { type: 'string' },
      space: { type: 'string', description: 'An organization (org_…)' },
      hours: HOURS,
    },
  },
  cloud_renders: { type: 'object', properties: { space: { type: 'string', description: 'An organization (org_…)' } } },
  cloud_render_link: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string' },
      space: { type: 'string' },
      hours: HOURS,
    },
  },
  cloud_render_delete: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, space: { type: 'string' } } },
} as const;

/** ops/cloud-renders.ts's CloudRender: one video in a cloud space (test/cloud-renders-rpc.types.ts keeps the copies here
 * the same as ops/). */
export type CloudRender = {
  id: string;
  name: string;
  size: number;
  sha256: string;
  type: string;
  project: string | null;
  composition: string | null;
  by: 'person' | 'agent';
  state: 'uploading' | 'ready';
  created: string;
};
/** ops/cloud-renders.ts's CloudRenders: a space's cloud renders, newest first, and the room they take. */
export type CloudRenders = { renders: CloudRender[]; used: number; quota: number | null };
/** A download link, and when it stops working. */
export type RenderLink = { url: string; expires: string };

export type CloudRenderResults = {
  cloud_render: CloudRender & RenderLink & { used: number; quota: number | null };
  cloud_renders: CloudRenders;
  cloud_render_link: RenderLink;
  cloud_render_delete: { id: string; deleted: boolean; used: number };
};
