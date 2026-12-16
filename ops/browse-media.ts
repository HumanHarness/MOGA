// The library's rows for the project's media files (browse, ops/registry.ts): pictures, sound, subtitles and LUTs on
// disk (videos are references, listed apart), and the media live sync left in the cloud (the web version keeps another
// device's there, and its own once its storage budget runs short, web/src/budget.ts): listed as they are, marked
// cloud, and brought when played.
import { liveMedia } from './media-away.ts';
import { kindInMedia, listMedia, type MediaKind } from './references.ts';

export type MediaRow = {
  kind: 'media' | 'reference';
  name: string;
  title: string;
  detail: string;
  media: MediaKind;
  folder: string;
  tags: string[];
  /** Not on this device: live sync left it in the cloud until it is played. */
  cloud?: true;
};

const WORD: Record<MediaKind, string> = { video: '视频', image: '图片', audio: '音频', subtitle: '字幕', lut: 'LUT', file: '文件' };
const sized = (n: number) => (n < 1e6 ? Math.ceil(n / 1e3) + ' KB' : (n / 1e6).toFixed(1) + ' MB');

export function mediaRows(dir: string, folderOf: (kind: string, name: string) => string): MediaRow[] {
  const rows: MediaRow[] = listMedia(dir).map((m) => ({
    kind: 'media',
    name: m.path,
    title: m.name,
    detail: `素材 · ${WORD[m.kind]} · ${sized(m.bytes)}`,
    media: m.kind,
    folder: folderOf('media', m.path),
    tags: [],
  }));
  for (const [rel, bytes] of Object.entries(liveMedia(dir).away ?? {})) {
    if (!rel.startsWith('media/')) continue;
    const k = kindInMedia(rel);
    const kind = k === 'video' ? 'reference' : 'media';
    rows.push({
      kind,
      name: rel,
      title: rel.split('/').pop()!,
      detail: `素材 · ${WORD[k]} · ${sized(bytes)}`,
      media: k,
      folder: folderOf(kind, rel),
      tags: [],
      cloud: true,
    });
  }
  return rows;
}
