// Where the project's media stand, in one place (ops/media-state.ts, media_state): each file in, still to come, on its
// way or failed, and whether the preview shows it now. A project opened from the web opens before its large media are
// in (ops/media-later.ts): this module brings them in (each a job with its bar in the library, imports.tsx), follows
// their downloads, tells the preview what the composition or asset it shows waits on (its chip in the preview's header), and
// draws the stage again when one of those arrives. Everything else asks here instead of reading fetch_media,
// downloads or the library on its own.
import { signal, untracked } from 'nsh';
import type { Download, MediaPhase, MediaState, PendingMedia } from '../../core/library.ts';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { base, rpc } from '../api';
import { asset, shownComposition, info, reference, mediaFile, revision, reviseProject } from '../store';
import { here, scoped, scopedComputed, scopeEffect } from '../scope';
import { importLater, jobs } from './imports';

export type { MediaState } from '../../core/library.ts';

/** A window opening another project gets a fresh set of paths, even for identically named media. */
const projectMedia = scopedComputed(() => {
  base();
  return { known: signal<Record<string, MediaState>>({}), sequence: 0, updated: new Map<string, number>() };
});

// A download event or a newer read can arrive while a composition's media are being read.
function merge(project: ReturnType<typeof projectMedia>, all: MediaState[], sequence = ++project.sequence) {
  project.known.update((known) => {
    const next = { ...known };
    for (const s of all) {
      if ((project.updated.get(s.path) ?? 0) > sequence) continue;
      project.updated.set(s.path, sequence);
      next[s.path] = s;
    }
    return next;
  });
}

async function read(input: RpcInput<'media_state'>, w = here()) {
  const project = projectMedia.of(w)();
  const sequence = ++project.sequence;
  const all = await rpc('media_state', input, w);
  if (w.closed || project !== projectMedia.of(w)()) return;
  merge(project, all, sequence);
  return all.map((s) => project.known()[s.path]!);
}

/** The media the composition or asset on the stage uses, by path. */
const used = scoped<string[]>([]);
/** The media the native stage's composition names as compiled (stage.rs `loaded`), imports, constants and component
 * inputs followed, which `media_state` reads from the source alone; null when the stage cannot tell them all. */
const staged = scoped<string[] | null>([]);

/** The native stage drew a composition that names `names` (null: it cannot tell them all). */
export function stageNames(names: string[] | null) {
  staged.set(names && names.map((n) => n.slice(Math.max(0, n.indexOf('media/')))));
}

/** Whether the stage's composition may show `p`: named, under a pattern of its folder ({}, %, *), or not all told. */
function staging(p: string): boolean {
  const names = staged();
  if (!names) return true;
  return names.some((n) => n === p || (/[{%*]/.test(n) && p.startsWith(n.slice(0, n.lastIndexOf('/') + 1))));
}

/** One file's state (media/… or /media/…, as elements and tabs name it); undefined when not asked about yet. A file on
 * its way has got as far as its bar in the library (its job, imports.tsx) says, which hears it before anything else. */
export function mediaState(p: string): MediaState | undefined {
  const s = projectMedia().known()[p.replace(/^\//, '')];
  if (!s || s.phase === 'ready' || s.phase === 'failed') return s;
  const j = jobs().find((x) => x.via === 'later' && x.path === s.path && x.state !== 'done' && x.state !== 'failed' && x.state !== 'cancelled');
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
  const c = shownComposition(),
    a = asset();
  revision();
  if (!c && !a) return used.set([]);
  const w = here();
  let current = true;
  void read(c ? { composition: c } : { asset: a }, w).then(
    (all) => {
      if (all && current) used.of(w).set(all.map((s) => s.path));
    },
    () => {
      if (current) used.of(w).set([]);
    },
  );
  return () => {
    current = false;
  };
});
// a file tab or a reference video: its own file
scopeEffect(() => {
  const p = mediaFile() || reference();
  if (!p || !p.replace(/^\//, '').startsWith('media/')) return;
  const w = here();
  let current = true;
  void read({ path: p }, w)
    .then((all) => {
      // one live sync left in the cloud comes now, its tab being open
      const away = all?.filter((s) => s.cloud && s.phase === 'coming');
      if (current && away?.length) void w.run(() => bring(away));
    })
    .catch(() => {});
  return () => {
    current = false;
  };
});

/** A download heard on the event stream (live.ts): a file on its way moves its state; one that came in is in. */
export function mediaDownloadHeard(d: Download) {
  const m = /^later:(.+)$/.exec(d.url ?? '');
  const s = m && projectMedia().known()[m[1]!];
  if (!s) return;
  if (d.status === 'done') return arrived(s.path);
  const phase: MediaPhase = d.status === 'failed' ? 'failed' : d.status === 'cancelled' ? 'coming' : 'downloading';
  merge(projectMedia(), [
    {
      ...s,
      phase,
      received: phase === 'downloading' ? Math.min(d.received, s.size) : undefined,
      error: phase === 'failed' ? d.error : undefined,
      preview: phase === 'failed' ? 'none' : 'waits',
    },
  ]);
}
/** Live sync says a media file moved (on its way here or to the Hub from another device, or in): asked again; true
 * once it is in. */
export function mediaHeard(p: string): Promise<boolean> {
  const w = here();
  return read({ path: p }, w)
    .then((all) =>
      w.run(() => {
        if (all?.[0]?.phase !== 'ready') return false;
        redrawIfShown(all[0].path);
        return true;
      }),
    )
    .catch(() => false);
}
/** A file came in: it plays, and the stage that waits on it draws again. */
function arrived(p: string) {
  const s = projectMedia().known()[p];
  if (s) merge(projectMedia(), [{ ...s, phase: 'ready', received: undefined, error: undefined, preview: 'plays' }]);
  redrawIfShown(p);
}
function redrawIfShown(p: string) {
  const shown = [reference(), mediaFile()].map((x) => x.replace(/^\//, ''));
  if (used().includes(p) || shown.includes(p) || staging(p)) reviseProject();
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
    const coming = await read({}, w);
    if (!coming) return;
    await w.run(() => bring(coming.filter((s) => s.phase !== 'downloading')));
  } catch {
    // listed again the next time the project is read
  } finally {
    bringing.delete(key);
  }
}
/** Brings files in (again, for those that did not come), each a job with its bar; each one in is marked in. */
export async function bring(files: PendingMedia[], retry = false) {
  const w = here();
  const project = projectMedia.of(w)();
  const { got, error } = await importLater(files, retry);
  if (w.closed || projectMedia.of(w)() !== project) return;
  w.run(() => got.forEach((g) => arrived(g.path)));
  // what did not come says so: asked again, with its error
  const left = files.filter((f) => !got.some((g) => g.path === f.path));
  await Promise.all(left.map((f) => read({ path: f.path }, w))).catch(() => {});
  return error;
}
