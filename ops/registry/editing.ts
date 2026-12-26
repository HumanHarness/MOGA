// What the operations that change a composition share: change one under the project's lock with the new props and
// names checked (mutateComposition), find an element or the list a new one goes into, a size from a format, and how a
// layer names a media file. Part of the operation registry (DP6).
import { idOf } from '../media-ids.ts';
import { MG } from '../project.ts';

/** How a layer names a file: "media:<id>", or its path while it is not on disk. */
export const mediaRef = (dir: string, p: string) => {
  const id = idOf(dir, p);
  return id ? `media:${id}` : p;
};
/** Video encoders want even sides. */
export function evenSides(i: { width?: number; height?: number }) {
  for (const v of [i.width, i.height]) if (v !== undefined && v % 2) throw new Error(`a side of ${v} px: sizes must be even (1920, 1080)`);
}
/** A size from a named format (and an orientation that turns it), else width × height as given, else the fallback. */
export function formatSize(i: { format?: string; orientation?: string; width?: number; height?: number }, fallback: { width: number; height: number }) {
  const f = i.format ? MG.FORMATS[i.format] : undefined;
  if (i.format && !f) throw new Error(`unknown format "${i.format}" (${Object.keys(MG.FORMATS).join(', ')})`);
  let width = i.width ?? f?.width ?? fallback.width,
    height = i.height ?? f?.height ?? fallback.height;
  if ((i.orientation === 'portrait' && width > height) || (i.orientation === 'landscape' && height > width)) [width, height] = [height, width];
  return { width, height };
}
