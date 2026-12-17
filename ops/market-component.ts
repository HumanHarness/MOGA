// The web and mobile player still load a document. They frame the requested item locally.
// The legacy Hub response uses the same placement for every item, including the publisher's clock.
import type { ComponentBuild } from '../core/component-builds.ts';
import { mergeTokens } from '../core/core.ts';
import type { Doc, TokenTree } from '../core/types.ts';
import kit from '../tokens/m3e.json' with { type: 'json' };
import video from '../tokens/tokens.json' with { type: 'json' };
import { PREVIEW_SECONDS, previewDoc, previewHint, stageComponent } from './component-build.ts';

let tokens: TokenTree | undefined;
export const previewTokens = () => (tokens ??= mergeTokens(kit as TokenTree, video as TokenTree));
export function marketDoc(item: ComponentBuild, hash: string): Doc {
  if (item.code === undefined) throw new Error(item.error);
  const { tag, schema, code } = item;
  const doc = previewDoc(tag, schema, { dur: previewHint(schema).dur ?? PREVIEW_SECONDS });
  return { ...doc, components: { [tag]: stageComponent(code, schema, hash.slice(7, 17)) } };
}
