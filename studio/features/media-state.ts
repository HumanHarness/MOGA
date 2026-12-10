// Where the project's media stand, in one place (ops/media-state.ts, media_state): each file in, still to come, on its
// way or failed, and whether the preview shows it now. A project opened from the web opens before its large media are
// in (ops/media-later.ts): this module brings them in (each a job with its bar in the library, imports.tsx), follows
// their downloads, tells the preview what the composition or asset it shows waits on (its chip in the preview's header), and
// draws the stage again when one of those arrives. Everything else asks here instead of reading fetch_media,
// downloads or the library on its own.
import { untracked } from 'nsh';
import { op } from '../api';
import { asset, composition, info, reference, mediaFile, revision, reviseProject } from '../store';
import { here, scoped, scopedComputed, scopeEffect } from '../scope';
import { importLater, jobs, type DownloadState, type Later } from './imports';

/** elsewhere: its bytes are only on another device, which says why on the file's entry (`only`): the cloud space was
 * full, it was kept off the cloud, or its upload is paused (ops/media-machine.ts). */
export type MediaPhase = 'ready' | 'coming' | 'downloading' | 'failed' | 'elsewhere' | 'missing';
export type MediaState = {
  path: string;
  kind: 'video' | 'audio' | 'image';
  phase: MediaPhase;
  size: number;
  received?: number;
  /** coming from another device (live sync): its bytes up to the Hub so far, and that device's name */
  uploading?: { done: number; from?: string };
  /** left in the cloud by live sync until played (the web version): brought when its tab opens */
  cloud?: true;
  /** its bytes are only on another device, and why */
  only?: { from: string; why: 'over-quota' | 'kept' | 'paused'; need?: number };
  error?: string;
  preview: 'plays' | 'waits' | 'none';
};

/** What media_state said, by path: the files still to come, and those the thing on the stage uses. */
const known = scoped<Record<string, MediaState>>({});
/** The media the composition or asset on the stage uses, by path. */
const used = scoped<string[]>([]);
const merge = (all: MediaState[]) => known.update((k) => ({ ...k, ...Object.fromEntries(all.map((s) => [s.path, s])) }));

/** One file's state (media/… or /media/…, as elements and tabs name it); undefined when not asked about yet. A file on
 * its way has got as far as its bar in the library (its job, imports.tsx) says, which hears it before anything else. */
export function mediaState(p: string): MediaState | undefined {
  const s = known()[p.replace(/^\//, '')];
  if (!s || s.phase === 'ready' || s.phase === 'failed') return s;
  const j = jobs().find((x) => x.via === 'later' && x.name === s.path.split('/').pop() && x.state !== 'done' && x.state !== 'failed');
  return j ? { ...s, phase: j.done > 0 ? 'downloading' : s.phase, received: Math.max(s.received ?? 0, Math.min(j.done, s.size)) } : s;
}
/** Whether the preview can show the file now: in and a format MOGA reads (a file never asked about is taken as in). */
export const playsNow = (p: string) => (mediaState(p)?.preview ?? 'plays') === 'plays';

/** What the preview's composition or asset waits on: its media not in yet, how far they have got, those only on
 * another device, and those that did not come (with a retry). */
export const waiting = scopedComputed(() => {
  const open = used()
    .map((p) => mediaState(p))
    .filter((s): s is MediaState => !!s && s.phase !== 'ready');
  const size = open.reduce((n, s) => n + s.size, 0);
  return {
    coming: open.filter((s) => s.preview === 'waits'),
    elsewhere: open.filter((s) => s.phase === 'elsewhere'),
    failed: open.filter((s) => s.phase === 'failed' || s.phase === 'missing'),
    progress: size ? open.reduce((n, s) => n + (s.received ?? 0), 0) / size : 0,
  };
});

// the composition or asset on the stage: what it uses, asked again when it changes
scopeEffect(() => {
  const c = composition(),
    a = asset();
  revision();
  if (!c && !a) return used.set([]);
  const w = here();
  void op<MediaState[]>('media_state', c ? { composition: c } : { asset: a })
    .then((all) =>
      w.run(() => {
        if (untracked(composition) !== c || untracked(asset) !== a) return;
        merge(all);
        used.set(all.map((s) => s.path));
      }),
    )
    .catch(() => w.run(() => used.set([])));
});
// a file tab or a reference video: its own file
scopeEffect(() => {
  const p = mediaFile() || reference();
  if (!p || !p.replace(/^\//, '').startsWith('media/')) return;
  const w = here();
  void op<MediaState[]>('media_state', { path: p })
    .then((all) => {
      w.run(() => merge(all));
      // one live sync left in the cloud comes now, its tab being open
      const away = all.filter((s) => s.cloud);
      if (away.length) void w.run(() => bring(away));
    })
    .catch(() => {});
});

/** A download heard on the event stream (live.ts): a file on its way moves its state; one that came in is in. */
export function mediaDownloadHeard(d: DownloadState) {
  const m = /^later:(.+)$/.exec(d.url ?? '');
  const s = m && known()[m[1]!];
  if (!s) return;
  if (d.status === 'done') return arrived(s.path);
  const phase: MediaPhase = d.status === 'failed' ? 'failed' : d.status === 'cancelled' ? 'coming' : 'downloading';
  merge([
    {
      ...s,
      phase,
      received: phase === 'downloading' ? Math.min(d.received, s.size) : undefined,
      preview: phase === 'failed' ? 'none' : 'waits',
    },
  ]);
}
/** Live sync says a media file moved (on its way here or to the Hub from another device, or in): asked again; true
 * once it is in. */
export function mediaHeard(p: string): Promise<boolean> {
  const w = here();
  return op<MediaState[]>('media_state', { path: p })
    .then((all) =>
      w.run(() => {
        merge(all);
        if (all[0]?.phase !== 'ready') return false;
        arrived(all[0].path);
        return true;
      }),
    )
    .catch(() => false);
}
/** A file came in: it plays, and the stage that waits on it draws again. */
function arrived(p: string) {
  const s = known()[p];
  if (s) merge([{ ...s, phase: 'ready', received: undefined, error: undefined, preview: 'plays' }]);
  const shown = [reference(), mediaFile()].map((x) => x.replace(/^\//, ''));
  if (used().includes(p) || shown.includes(p)) reviseProject();
}

// A project opened from the web (a sample, a public project) opens before its large media are in: they come now, each
// a placeholder with its bar in the library and the rail's ring counting them all. Once per project in each window.
const bringing = new Set<string>();
scopeEffect(() => {
  const i = info();
  if (i?.later) untracked(() => void bringLater(i.id));
});
async function bringLater(id: string) {
  const w = here();
  const key = `${w.key}:${id}`;
  if (bringing.has(key)) return;
  bringing.add(key);
  try {
    const coming = await op<MediaState[]>('media_state', {});
    w.run(() => merge(coming));
    await w.run(() => bring(coming.filter((s) => s.phase !== 'downloading')));
  } catch {
    // listed again the next time the project is read
  } finally {
    bringing.delete(key);
  }
}
/** Brings files in (again, for those that did not come), each a job with its bar; each one in is marked in. */
export async function bring(files: Pick<MediaState, 'path' | 'size' | 'kind'>[]) {
  const w = here();
  const got = await importLater(files.map((f): Later => ({ path: f.path, size: f.size, kind: f.kind })));
  w.run(() => got.forEach((g) => arrived(g.path)));
  // what did not come says so: asked again, with its error
  const left = files.filter((f) => !got.some((g) => g.path === f.path));
  if (left.length)
    await Promise.all(left.map((f) => op<MediaState[]>('media_state', { path: f.path })))
      .then((all) => w.run(() => merge(all.flat())))
      .catch(() => {});
}
