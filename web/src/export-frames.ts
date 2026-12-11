// One bounded worker-local store for immutable preview and export pictures. The budget covers all projects together.
// Each export admits at most a budget's worth of pictures, so scanning a long film again can reuse its prefix.
import { bakeFrameKeyer, fingerprint } from '../../core/bake-key.ts';
import { frameKeyer } from '../../core/frame-keyer.ts';
import type { Compiled, CompiledLayer } from '../../core/types.ts';
import type { ExportMedia, Pixels } from './stage-doc.ts';

const maxFrames = 8192;
const budget = 64 * 1024 * 1024;
type Picture = { width: number; height: number; bytes: Blob };
const pictures = new Map<string, Picture>();
let held = 0;

function retain(id: string, width: number, height: number, bytes: Blob) {
  if (pictures.has(id) || bytes.size > budget) return;
  while (held + bytes.size > budget || pictures.size >= maxFrames) {
    const oldest = pictures.keys().next().value!;
    held -= pictures.get(oldest)!.bytes.size;
    pictures.delete(oldest);
  }
  pictures.set(id, { width, height, bytes });
  held += bytes.size;
}
function recent(id: string) {
  const found = pictures.get(id);
  if (found) {
    pictures.delete(id);
    pictures.set(id, found);
  }
  return found;
}

const mediaOf = (l: CompiledLayer) => /^\.?\/?(media\/.+)$/.exec(String(l.props.src))?.[1];

/** Which immutable media the stage needs to identify for this export. Undefined means paint every request:
 * scripts can carry state across seeks, and a mutable stylesheet, LUT or remote URL has no content identity. */
export function exportMedia(c: Compiled): ExportMedia | undefined {
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return;
  const files: ExportMedia = {};
  const externalCss = /(?:url|image|image-set|cross-fade)\s*\(|\\|\/\*/i;
  for (const source of [c, ...Object.values(c.nested ?? {})]) {
    const f = source.presentation ?? source;
    if (f.meta.fonts?.length || externalCss.test(JSON.stringify([f.meta.background, f.tokens, f.groups]))) return;
    for (const l of f.groups.flatMap((g) => g.layers)) {
      if (['code', 'html', 'component'].includes(l.type)) return;
      if (l.type === 'adjustment' && (l.props.lut || l.anim.some((s) => s.prop === 'lut'))) return;
      if (l.type !== 'video' && l.type !== 'image') continue;
      const src = mediaOf(l);
      if (!src || l.anim.some((s) => s.prop === 'src')) return;
      if (l.type === 'image' || !files[src]) files[src] = l.type;
    }
  }
  return files;
}

export function exportFrames(c: Compiled, dir: string, scale: number, alpha: boolean, mediaHashes: Record<string, string>, theme = c.meta.theme) {
  const head = (f: Compiled) => fingerprint([dir, scale, alpha, theme, f.meta, f.tokens]);
  const key = frameKeyer(c, {
    hash: fingerprint,
    head: head(c),
    nestedHead: head,
    theme,
    extra: (g) =>
      g.layers.flatMap((l) => {
        const src = mediaOf(l);
        return src ? [mediaHashes[src]] : [];
      }),
  });
  return framePictures(key);
}

/** A preview picture belongs to the loaded project, view, pixel size and drawing backend.
 * Media-backed or scripted compositions keep their existing bake path until the stages
 * can all prove they loaded the same immutable inputs. */
export function bakePictures(
  c: Compiled,
  dir: string,
  variant: { fresh?: boolean; scale: number; motion?: string; group?: string; previewScale?: number; theme?: 'light' | 'dark' },
  backend: 'stage' | 'host',
  preparedFrame?: (n: number) => string,
) {
  const media = exportMedia(c);
  if (!media || Object.keys(media).length) return;
  const prefix = fingerprint([dir, variant.scale, variant.motion, variant.group, variant.previewScale, backend]);
  const frame = preparedFrame ?? bakeFrameKeyer(c, variant.theme ?? c.meta.theme ?? 'light', variant.previewScale);
  return framePictures((n) => 'bake-' + prefix + '-' + frame(n), !variant.fresh);
}

function framePictures(key: (n: number) => string, reuse = true) {
  let used = 0;
  let hits = 0;
  let count = 0;
  return {
    png(n: number) {
      return reuse ? recent(n + '-' + key(n))?.bytes : undefined;
    },
    savePng(n: number, width: number, height: number, blob: Blob) {
      retain(n + '-' + key(n), width, height, blob);
    },
    get hits() {
      return hits;
    },
    async pixels(n: number, paint: () => Promise<Pixels>, healthy: () => boolean): Promise<Pixels> {
      if (used >= budget || ++count > maxFrames || !healthy()) return paint();
      const id = n + '-' + key(n);
      const found = reuse && recent(id);
      if (found) {
        used += found.bytes.size;
        try {
          const data = await new Response(found.bytes.stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
          hits++;
          return { width: found.width, height: found.height, data };
        } catch {
          return paint();
        }
      }
      const shot = await paint();
      if (!healthy()) return shot;
      let bytes: Blob;
      try {
        bytes = await new Response(new Blob([shot.data]).stream().pipeThrough(new CompressionStream('deflate'))).blob();
      } catch {
        return shot;
      }
      used += bytes.size;
      if (used > budget || !healthy()) return shot;
      retain(id, shot.width, shot.height, bytes);
      return shot;
    },
  };
}
