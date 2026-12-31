// A video used where it already is on disk (link_reference; import_file links one given by its path the same way).
import path from 'node:path';
import { changeConfig } from '../config-file.ts';
import { withColour, takeIn, tsxSrc } from '../media-ids.ts';
import type { Operation } from '../operation.ts';
import { prepareProxy } from '../proxy.ts';
import { probeReference } from '../references.ts';

export const LINK_REFERENCE: Operation = {
  name: 'link_reference',
  fr: 'FR1',
  description:
    'Use a video where it already is on disk as a reference, without copying it (kept in moga.json "references"). On first link, explicit camera metadata sets the colour interpretation. Returns it as search kind reference does, with its id and src (its path in the project, what a TSX composition writes).',
  mutates: true,
  input: { type: 'object', required: ['path'], properties: { path: { type: 'string', description: 'Absolute path of the video' } } },
  positional: ['path'],
  run: async (ctx, i) => {
    if (!path.isAbsolute(i.path)) throw new Error('link a video by its absolute path; videos inside the project need no link');
    const r = probeReference(ctx.project.dir, i.path);
    const cfg = changeConfig(ctx.project.dir, (c) => (c.references = [...new Set([...(c.references ?? []), r.path])]));
    ctx.project.config.references = cfg.references;
    const identified = (await takeIn(ctx.project.dir, r.path, { original: i.path }))!;
    prepareProxy(ctx.project.dir, r.path);
    return { ...withColour(ctx.project.dir, r), ...identified, src: tsxSrc(ctx.project.dir, r.path) };
  },
};
