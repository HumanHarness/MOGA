import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { rpcOperation, type Operation } from '../operation.ts';
import { collectDeckMedia } from '../presentation-deck-media.ts';
import { deckHtml, deckPages, portableDeck } from '../presentation-deck.ts';
import { MG, Project } from '../project.ts';
import { rel } from './inputs.ts';

export const PRESENTATION_DECK_OPERATIONS: Operation[] = [
  rpcOperation('export_html', {
    fr: 'FR4',
    writes: true,
    description:
      'Export a composition as an offline HTML slide deck. Each page plays its original timeline range through the MOGA stage; no slide is flattened into video. Pages default to sequential top-level compositions, or specify breaks. Embeds supported project-local audio and video. Custom components are executable and require allow_components; they run in an opaque-origin sandbox with restricted resource loads.',
    positional: ['composition'],
    run: async (ctx, i) => {
      const ownPin = !ctx.project.isPinned(i.composition);
      const composition = ownPin ? ctx.project.pin(i.composition, i.lang) : i.composition;
      try {
        const c = ctx.project.compiled({ composition });
        const name = Project.unpinned(i.composition);
        const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, name + '-deck.html'));
        if (path.extname(out).toLowerCase() !== '.html') throw new Error('name the output <name>.html');
        const range = MG.frameRange(c);
        const pages = deckPages(c, range, i.breaks);
        const media = collectDeckMedia(ctx.project.dir, c);
        const deck = portableDeck(c, ctx.project.stageDoc(composition), ctx.project.tokensFor(composition), pages, i.theme, {
          media,
          allowComponents: i.allow_components,
        });
        const html = deckHtml(deck, c.meta.title || name, await ctx.htmlDeckStage?.());
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const partial = out + '.' + randomUUID() + '.partial';
        try {
          fs.writeFileSync(partial, html, { flag: 'wx' });
          fs.renameSync(partial, out);
        } finally {
          fs.rmSync(partial, { force: true });
        }
        return { out: rel(ctx, out), playback: 'moga-stage', fps: c.meta.fps, pages };
      } finally {
        if (ownPin) ctx.project.unpin(composition);
      }
    },
  }),
];
