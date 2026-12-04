// A package's live preview (DP14): each of its components built as MOGA builds it (ops/component-build.ts) and set on
// its own in a preview document, ready for a stage to load and scrub (runtime/host.ts "load" with doc and tokens). The
// website's market page shows it in place of the cover. Nothing here needs the publisher: any package that imports
// has one. Built once per package hash and kept (the same bytes always build to the same preview).
import { buildComponent, previewDoc, previewHint, stageComponent, type Builder } from '../ops/component-build.ts';
import { readAny } from '../ops/package-format.ts';
import { componentLook, type ComponentIcon, type Label } from '../core/labels.ts';
import { mergeTokens } from '../core/core.ts';
import type { ComponentSchema, Doc, TokenTree } from '../core/types.ts';
import kit from '../tokens/m3e.json' with { type: 'json' };
import video from '../tokens/tokens.json' with { type: 'json' };

/** Bumped when what a preview holds changes, so previews kept under the old one are built again. */
export const STAGE_FORMAT = 3;
/** How long a preview runs, in seconds: long enough for an entrance and a settle, short enough to scrub. */
export const PREVIEW_SECONDS = 3;

/** One component's preview, with the label and icon its chip shows (core/labels.ts componentLook). */
export type StageItem = { tag: string; title: string; description: string; label: Label; icon: ComponentIcon; doc?: Doc; error?: string };
export type Stage = { format: number; name: string; version: string; hash: string; items: StageItem[]; tokens: TokenTree };

let tokens: TokenTree | undefined;

/** The preview of a package's bytes: one item per component (a bundle's in its order), each with its document or why it has none. */
export async function stageOf(bytes: Uint8Array, es: Builder): Promise<Stage> {
  const { manifest: m, files } = readAny(bytes);
  const folders: [string, string][] =
    m.kind === 'component' ? [[m.tag, '']] : m.items.filter((i) => i.kind === 'component').map((i) => [i.name, `components/${i.name}/`]);
  const text = new TextDecoder();
  const items: StageItem[] = [];
  for (const [tag, prefix] of folders) {
    const own: Record<string, string> = {};
    for (const [rel, b] of Object.entries(files)) if (rel.startsWith(prefix)) own[rel.slice(prefix.length)] = text.decode(b);
    let schema: ComponentSchema;
    try {
      schema = JSON.parse(own['schema.json']);
      if (!schema?.properties || typeof schema.properties !== 'object') throw new Error('no properties');
    } catch {
      items.push({ tag, title: tag, description: '', ...componentLook(undefined, items.length), error: 'its schema.json does not read' });
      continue;
    }
    const item: StageItem = { tag, title: schema.title || tag, description: schema.description || '', ...componentLook(schema, items.length) };
    try {
      const code = await buildComponent(es, own);
      // framed as preview_component frames it (its x-moga-preview, else the whole 16:9 frame), playing on its own clock
      const doc = previewDoc(tag, schema, { dur: previewHint(schema).dur ?? PREVIEW_SECONDS });
      item.doc = { ...doc, components: { [tag]: stageComponent(code, schema, m.hash.slice(7, 17)) } };
    } catch (e) {
      item.error = `does not build: ${(e as { errors?: { text: string }[] }).errors?.[0]?.text ?? (e as Error).message}`;
    }
    items.push(item);
  }
  tokens ??= mergeTokens(kit as TokenTree, video as TokenTree);
  return { format: STAGE_FORMAT, name: m.name, version: m.version, hash: m.hash, items, tokens };
}
