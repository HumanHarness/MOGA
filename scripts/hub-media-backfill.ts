// Gives the media items published before packing measured them (a bundle's footage, sound and pictures packed before
// media said what they are, or without ffmpeg) what the Marketplace needs to show them: their duration, size, frame rate
// and waveform (POST …/media/<name>/info), a cover, a video's frames and a sound to hear (hub/items.ts). Reads the Hub's
// public item list, downloads each such file (GET …/file), measures it with ffmpeg and sends what it made as MOGA.
//
//   node scripts/hub-media-backfill.ts            lists what it would fill in (nothing changes on the Hub)
//   node scripts/hub-media-backfill.ts --apply    measures and sends as MOGA (a person who runs the Hub signed in)
//
// MOGA_HUB_URL picks another Hub (`pnpm hub:local`). Run it again any time: an item measured and previewed is left as it is.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mediaPreviews, measureMedia } from '../ops/media-info.ts';
import type { MediaInfo } from '../ops/media-meta.ts';

export type BackfillItem = {
  kind: string;
  name: string;
  media?: MediaInfo;
  previews?: Record<string, string>;
  audio?: string;
  sprite?: string;
  file?: string;
  package: { name: string; hash: string };
};

/** What an item lacks of what packing gives a media file now: its measurements, its cover, its frames, its sound. */
export function missing(i: BackfillItem): string[] {
  const m = i.media;
  const type = m?.type;
  const out: string[] = [];
  if (!type) return ['type'];
  if (type !== 'image' && m?.duration === undefined) out.push('duration');
  if (type !== 'audio' && (m?.width === undefined || m?.height === undefined) && !/\.svg$/i.test(i.name)) out.push('size');
  if (type === 'audio' && !m?.peaks) out.push('peaks');
  if (type !== 'audio' && !i.previews && !/\.svg$/i.test(i.name)) out.push('cover');
  if (type === 'video' && !i.sprite) out.push('frames');
  if (type === 'audio' && !i.audio) out.push('sound');
  return out;
}

if (import.meta.main) {
  const apply = process.argv.includes('--apply');
  const hub = { ...(await import('../ops/hub.ts')), ...(await import('../ops/hub-covers.ts')) };
  if (apply) hub.actAsMoga();
  const base = hub.hubUrl();
  const all: BackfillItem[] = [];
  for (let offset = 0; offset < 10000; offset += 100) {
    const r = await fetch(`${base}/v1/items?kind=media&sort=updated&limit=100&offset=${offset}`);
    if (!r.ok) throw new Error(`${base}/v1/items: ${r.status}`);
    const page = ((await r.json()) as { items: BackfillItem[] }).items;
    all.push(...page);
    if (page.length < 100) break;
  }
  const todo = all.map((i) => ({ i, lacks: missing(i) })).filter((x) => x.lacks.length);
  console.log(`${all.length} media items on ${base}; ${todo.length} lack something`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-media-backfill-'));
  for (const { i, lacks } of todo) {
    console.log(`${i.package.name} ${i.name}: ${lacks.join(', ')}`);
    if (!apply || !i.file) continue;
    const file = path.join(tmp, path.basename(i.name));
    const res = await fetch(i.file, { headers: hub.authed() });
    if (!res.ok) {
      console.log(`  skipped: its file answered ${res.status}`);
      continue;
    }
    fs.writeFileSync(file, new Uint8Array(await res.arrayBuffer()));
    try {
      const measured = await measureMedia(file);
      await hub.setItemInfo(i.package.hash, i.name, measured);
      const p = await mediaPreviews(file, { ...measured, ...i.media });
      if (p.cover && !i.previews) for (const theme of ['light', 'dark'] as const) await hub.setItemCover(i.package.hash, 'media', i.name, theme, p.cover);
      if (p.sprite && !i.sprite) await hub.setItemMedia(i.package.hash, i.name, 'sprite', p.sprite);
      if (p.audio && !i.audio) await hub.setItemMedia(i.package.hash, i.name, 'audio', p.audio);
      console.log(
        `  sent: ${[measured.duration ? `${measured.duration} s` : '', measured.width ? `${measured.width}×${measured.height}` : '', p.cover ? 'cover' : '', p.sprite ? 'frames' : '', p.audio ? 'sound' : ''].filter(Boolean).join(', ')}`,
      );
    } catch (e) {
      console.log(`  failed: ${(e as Error).message}`);
    } finally {
      fs.rmSync(file, { force: true });
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
