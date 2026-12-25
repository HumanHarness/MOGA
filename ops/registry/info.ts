import { rpcOperation } from '../operation.ts';
import { MG } from '../project.ts';
import { openNotes } from '../feedback.ts';
import * as projects from '../projects.ts';
import { labelsOf } from '../labels.ts';
import { pageDomains } from '../page-domains.ts';
import { mediaLater } from '../media-later.ts';
import { readOnlyWhy } from '../live-sync.ts';
import { isTrackComposition } from '../../core/tracks.ts';
import { tsxNames, tsxSummary } from '../tsx-list.ts';
import * as history from '../history.ts';
import { tsxOrigins } from './tsx-origin.ts';

export const projectInfo = rpcOperation('info', {
  fr: 'FR1',
  description:
    'Project summary: name, about (project_settings) when it has one, compositions with their duration, assets, token count, from ({ package, version }) when it was opened from a project package, cover when one was picked (set_cover), and pageDomains when its pages may read from the web (page_domains). historyHead identifies the version and tsxOrigins identifies TSX compositions across renames within this copy. A quick first look at a project; search lists every item in it.',
  run: (ctx) => {
    const names = tsxNames(ctx.project);
    const open = openNotes(ctx.project);
    const reads = pageDomains(ctx.project.dir);
    return {
      historyHead: history.head(ctx.project)?.id ?? null,
      tsxOrigins: tsxOrigins(ctx.project, names),
      ...(ctx.project.config.openingComposition ? { openingComposition: ctx.project.config.openingComposition } : {}),
      ...(!ctx.project.config.compositionFiles && !ctx.project.config.view && !readOnlyWhy(ctx.project.dir) ? { needsCompositionFiles: true } : {}),
      id: projects.idOf(ctx.project.dir),
      name: ctx.project.name,
      dir: ctx.project.dir,
      compositions: ctx.project
        .list('compositions')
        .map((n) => {
          const c = ctx.project.compiled({ composition: n });
          return {
            name: n,
            title: c.meta.title || n,
            ...labelsOf(c.meta, isTrackComposition(c.doc)),
            duration: MG.duration(c),
            elements: MG.layersOf(c).length,
            nested: c.groups.length - 1,
            width: c.meta.width,
            height: c.meta.height,
            fps: c.meta.fps,
            nests: MG.nestedNames(c.doc),
            openNotes: open.get(n) ?? 0,
          };
        })
        .concat(names.map((n) => tsxSummary(ctx.project, n, open))),
      assets: ctx.project.list('assets'),
      langs: ctx.project.langs(),
      tokens: Object.keys(MG.flattenTokens(ctx.project.tokens())).length,
      ...(reads.domains.length ? { pageDomains: reads } : {}),
      // what came from elsewhere (media still to come, the project package it was opened from), the cover and about set by hand
      ...projects.cameFromAndSet(ctx.project.dir, mediaLater(ctx.project.dir).length, ctx.project.config),
    };
  },
});
