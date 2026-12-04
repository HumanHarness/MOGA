// The media files a composition or an asset draws or plays (FR1), nested compositions and the assets it uses included,
// by path (media ids resolved): what its preview waits on while a project's media still come (media-state.ts).
import { resolveMedia } from './media-ids.ts';
import { mediaIn } from './exchange.ts';
import type { Project } from './project.ts';

export function mediaUsed(p: Project, what: { composition: string } | { asset: string }): string[] {
  const doc = resolveMedia(p.dir, 'asset' in what ? p.assetDoc(what.asset) : p.stageDoc(what.composition)) as unknown as Record<string, unknown>;
  // a stage doc carries every asset of the project: only those its elements use count
  const { assets, ...rest } = doc;
  const named = JSON.stringify(rest);
  const used = Object.entries((assets as Record<string, unknown> | undefined) ?? {}).filter(([name]) => named.includes(JSON.stringify(name)));
  return [...mediaIn([rest, used.map(([, a]) => a)])].sort();
}
