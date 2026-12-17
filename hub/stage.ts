// Compatibility only. Released clients and the Marketplace site load this format directly.
import type { PackageBuilds } from '../core/component-builds.ts';
import { componentLook } from '../core/labels.ts';
import { marketDoc, previewTokens } from '../ops/market-component.ts';

export const STAGE_FORMAT = 3;
export function stageOf(builds: PackageBuilds) {
  const { name, version, hash } = builds;
  const items = builds.items.map((item, index) => {
    const { tag, schema } = item;
    const label = { tag, title: schema?.title || tag, description: schema?.description || '', ...componentLook(schema, index) };
    try {
      return { ...label, doc: marketDoc(item, hash) };
    } catch (error) {
      return { ...label, error: error instanceof Error ? error.message : String(error) };
    }
  });
  return { format: STAGE_FORMAT, name, version, hash, items, tokens: previewTokens() };
}
