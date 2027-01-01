import { elementSearchInput } from '../../core/element-search.ts';
import type { Context } from '../context.ts';
import { motionPresets } from '../motion-presets.ts';
import type { In, Operation } from '../operation.ts';
import { MG } from '../project.ts';
import * as refs from '../refs.ts';
import { openHub } from './search-hub.ts';
import { curvePresets, graphPresets, openNode } from '../search-graph.ts';
import { searchPage, searchDetail } from '../search-page.ts';

/** A Marketplace package, opened by ref. */
const HUB = 'hub_package:';

export function searchOperation(kinds: string[], searchRows: (ctx: Context, i: In) => Promise<unknown>): Operation {
  return {
    name: 'search',
    fr: 'FR1',
    description:
      'Find project items by kind and words. Use kind component for TSX imports, element for text or /regex/ in a composition, token for resolved values, preset for motion, layer or curve (filter.family; target checks layer compatibility), node for this compiler’s ports and parameters, said for the moments a transcribed file or a subtitle file says the words (media:<id>@<from>-<to>), or a composition shows them as a caption (composition:<name>/<track>@<from>-<to>, seconds on its clock; lookup one for the lines around it and, for a transcript line, where the timeline plays its sound). Use participant alone for anonymous activity, branch alone (optional composition) for project branches to pin in link compare. The person\'s own footage, pictures and music on this computer that is not in the project yet: kind computer_file (q: words of its name or folder, none: newest first; filter {dir, kind: video|image|audio}); look { file } shows them and import_file { path } brings one in. The Marketplace online: kind hub_package finds packages of components, sounds, pictures, looks, skills (how to make a kind of film) and whole projects by words in English or Chinese; kind hub_item single things in them (filter.kind: skill, layer, media, composition, lut; filter.use: music, sfx, footage…); ref hub_package:<name> opens one with what it holds; hub_import brings in what the person said yes to. Media filter: {uses:path}, {missing:true} or {credits:true}. filter narrows one kind (e.g. {role:"enter"}). Repeat with cursor: nextCursor for more. Open one result or a list by ref alone. Concatenate jsonPart pages for long details.',
    input: {
      type: 'object',
      properties: {
        ref: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, minItems: 1 }] },
        cursor: { type: 'integer', minimum: 0 },
        target: { type: 'object', required: ['path', 'element'], properties: { path: { type: 'string' }, element: { type: 'string' } } },
        q: elementSearchInput.properties.q,
        kind: {
          anyOf: [{ enum: kinds }, { type: 'array', items: { enum: kinds } }],
          description: "One kind, or a list of kinds (default: the project's own things)",
        },
        filter: { type: 'object', description: 'Options of that kind' },
        composition: elementSearchInput.properties.composition,
        folder: { type: 'string', description: 'Library folder ("" the top)' },
        tag: { type: 'string', description: 'Keep hits with this tag (as #tag in q)' },
        limit: elementSearchInput.properties.limit,
      },
    },
    positional: ['q'],
    run: async (ctx, i) => {
      if (i.ref !== undefined) {
        if (Object.keys(i).some((k) => k !== 'ref' && k !== 'cursor')) throw new Error('Open ref alone, without search filters.');
        const open = async (ref: string) => {
          if (ref.startsWith('node:')) return openNode(ref);
          if (ref.startsWith(HUB)) return openHub(ctx, ref.slice(HUB.length));
          if (ref.startsWith('layer-preset:') || ref.startsWith('curve:')) {
            const row = (ref.startsWith('curve:') ? curvePresets() : graphPresets(ctx.project.dir)).find((v) => v.ref === ref);
            if (!row) throw new Error('Unknown preset ' + ref);
            return row;
          }
          if (ref.startsWith('preset:')) {
            const row = motionPresets(ctx.project).find((r) => r.name === ref.slice(7));
            if (!row) throw new Error('Unknown preset ' + ref);
            return row;
          }
          if (/^\{[^{}]+\}$/.test(ref)) {
            const item = MG.flattenTokens(ctx.project.tokens())[ref.slice(1, -1)];
            if (!item) throw new Error('Unknown token ' + ref);
            return { ref, ...item };
          }
          return refs.open(ctx, ref, Number.MAX_SAFE_INTEGER);
        };
        return searchDetail(Array.isArray(i.ref) ? await Promise.all(i.ref.map(open)) : await open(i.ref), i.cursor);
      }
      const page = (ctx.surface === 'mcp' && ctx.by) || i.cursor !== undefined;
      const result = await searchRows(ctx, page ? { ...i, limit: Number.MAX_SAFE_INTEGER } : i);
      return page && Array.isArray(result) ? searchPage(result, i.cursor, i.limit ?? (i.kind === 'preset' ? 50 : 20)) : result;
    },
  };
}
