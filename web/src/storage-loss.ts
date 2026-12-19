// Seeing that the browser emptied the tab's folder in browser storage (OPFS) while tabs are open, and what each tab
// does then (#2046, docs/decisions/web.md#files; checked in formal/opfs/StorageTabs.tla). store.ts mirrors each tab's
// memory to storage; when storage is emptied under it, every tab that holds projects in memory writes them again.
//
// The mirror's own file at the top of the folder (SENTINEL) holds a generation, a random id written once storage opens
// and again by each tab that writes its memory back. Each tab keeps the generation it read or wrote. Gone, the storage
// was emptied; another generation, another tab already wrote its memory back (or started afresh on the emptied
// storage), and this tab writes its own too, which the first tab's check alone (the file being there) missed. A tab
// that writes a new generation tells the others (tabs.ts tell), so they look at once rather than at their next write.
// One that writes its memory over another tab's fresh start writes a new generation too, so the tabs that still had the
// old one merge onto it rather than write their own files over it.
// A generation's prefix says who wrote it: start: a start that read storage empty (a fresh start); first: a tab's first
// one written over storage that lost nothing (its own start's was refused, storage full, or a start found projects
// there without one); repair: a tab that wrote its memory back.
// A tab with no generation (storage was full when it started, so the file was never written) looks instead for a file
// it knows storage held (the start project's moga.json): gone, storage was emptied. Told of a generation, it reads a
// first: one as kept (takes it), a start: one as restarted and a repair: one as repaired, as any tab does.

/** The mirror's own file at the top of the tab's folder in browser storage. */
export const SENTINEL = '.moga-kept';

/** How often a mirror with nothing to write still looks at storage (StorageLoss.tla, Look). Nothing else makes an idle
 * tab look: a site-data clear or an eviction says nothing to the tab, and its mirror otherwise looks only when it has
 * something to write, comes back to the foreground, or is told by another tab. So an idle tab holding the only copy
 * would never write it back, and a reload or a crash then lost it. The look reads one small file (SENTINEL, a few dozen
 * bytes; for a tab that never wrote one, the start project's moga.json) and never walks the folder, under the lock the
 * mirror already takes each second (store.ts flush): every 5 s keeps that to a read an idle tab barely notices while
 * a clear stays unwritten for seconds, not until the next edit. */
export const LOOK_EVERY = 5000;

/** What a look at storage found: kept as this tab last saw it; emptied (nobody wrote back yet); written back by another
 * tab from its memory (repaired: what it wrote merges as another tab's edits do); or started afresh on it by another
 * tab (restarted: what it wrote is a new tab's empty start, and this tab's own files win over it). */
export type Seen = 'kept' | 'emptied' | 'repaired' | 'restarted';

/** Why a tab writes a generation, its prefix (start:, first:, repair:): see the top of this file. */
export type Why = 'start' | 'first' | 'repair';

type Dir = Pick<FileSystemDirectoryHandle, 'getDirectoryHandle' | 'getFileHandle'>;

const NOT_THERE = 'NotFoundError';

/** A stored file's text, null when it is not there, undefined when storage would not say (another error). */
async function text(root: Dir, rel: string): Promise<string | null | undefined> {
  try {
    let d = root;
    const parts = rel.split('/');
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return await (await (await d.getFileHandle(parts.at(-1)!)).getFile()).text();
  } catch (err) {
    return (err as Error)?.name === NOT_THERE || (err as Error)?.name === 'TypeMismatchError' ? null : undefined;
  }
}

export class Sentinel {
  /** The generation this tab read at its start, wrote, or took from another tab; null while it has none. */
  gen: string | null = null;
  private fresh: () => string;
  private now: () => number;
  constructor(fresh: () => string = () => crypto.randomUUID(), now: () => number = () => performance.now()) {
    this.fresh = fresh;
    this.now = now;
  }

  /** When this tab last looked (look). */
  private lookedAt = 0;
  /** Whether a mirror with nothing to write is to look anyway: LOOK_EVERY since the last look. */
  idle(): boolean {
    return this.now() - this.lookedAt >= LOOK_EVERY;
  }

  /** A new generation this tab is to write (its write-back's), which storage refused: the next mirror writes one again,
   * never taking a start: generation there (which would leave the tabs with nothing agreed to merge from). */
  private owed = false;

  /** Another tab told it wrote a new generation (store.ts hear): the next look reads it even with none of its own. */
  told() {
    this.heard = true;
  }
  private heard = false;

  /** Whether storage was emptied under this tab since it last looked. `known`: files this tab knows storage holds, by
   * their path in the tab's folder, for a tab with no generation yet. A tab with none that was told of a repair: or a
   * start: generation writes its memory back (repaired, restarted): the files this tab knows of may be back already
   * (written back, or the fresh start's own start project), so without it this tab would never write back the projects
   * only it holds. Not taken for emptied: that would let go of the projects it has not read, which storage still has.
   * Told of a first: generation, it takes it (kept): nothing was emptied, and its memory written over storage as over
   * a fresh start, with nothing agreed, would put its older copies over that tab's edits. A tab with a generation that
   * finds another's first: one merges onto it (repaired), never writes over it (formal/opfs/StorageTabs.tla, Full). */
  async look(root: Dir, known: string[] = []): Promise<Seen> {
    this.lookedAt = this.now();
    const told = this.heard;
    this.heard = false;
    if (this.gen === null) {
      for (const rel of known) if ((await text(root, rel)) === null) return 'emptied';
      if (!told) return 'kept';
    }
    const now = await text(root, SENTINEL);
    if (now === undefined || now === this.gen) return 'kept';
    if (now === null) return 'emptied';
    if (this.gen === null && now.startsWith('first:')) {
      this.gen = now;
      return 'kept';
    }
    return now.startsWith('start:') ? 'restarted' : 'repaired';
  }

  /** Makes sure storage holds a generation this tab knows: another tab's when there is one (taken), else a new one,
   * written with `write`; `why`: this tab starts on storage it read empty, writes its first over storage that holds
   * projects (first), or writes its memory back. True when this tab wrote a new one (the other tabs are to be told);
   * throws when storage refuses it (the next mirror tries again). A write-back over
   * another tab's fresh start (restarted) writes a new one too: kept, a tab with the same old generation would also
   * see restarted and write its files over this one's, as nothing they agreed on is left to merge from; told, it and
   * the tab that started afresh see repaired and merge onto it (formal/opfs/StorageTabs.tla). Never over a first: one,
   * which emptied nothing: merged onto, it keeps that tab's edits. */
  async keep(root: Dir, why: Why, write: (data: Uint8Array) => Promise<void>): Promise<boolean> {
    const now = await text(root, SENTINEL);
    if (now && !(why === 'repair' && now.startsWith('start:') && now !== this.gen)) {
      this.gen = now;
      this.owed = false;
      return false;
    }
    const gen = `${why}:${this.fresh()}`;
    try {
      await write(new TextEncoder().encode(gen));
    } catch (err) {
      this.lost(why);
      throw err;
    }
    this.gen = gen;
    this.owed = false;
    return true;
  }

  /** The generation `why` wrote did not reach storage (refused, or the browser cannot write there): this tab has none,
   * and a write-back's stays owed. */
  lost(why: Why) {
    this.gen = null;
    if (why === 'repair') this.owed = true;
  }

  /** After a mirror that found `seen` and wrote files (`wrote`): the generation to write (keep), or null for none. A
   * write-back writes a new one, and so does a mirror after one whose generation storage refused; a tab with none
   * writes its first once a write of its lands (first: storage lost nothing, so never a start: one, which the tabs
   * with none would take for a fresh start on emptied storage and write their memory over it). */
  due(seen: Seen, wrote: boolean): Why | null {
    if (seen !== 'kept' || this.owed) return 'repair';
    return !this.gen && wrote ? 'first' : null;
  }
}

/** A tab's start: reads the tab's folder (`read`, which takes the generation storage holds into the sentinel) and,
 * with none there, writes one (`keep`, given what `read` found: start: on storage it read empty, else first:), alone
 * among the origin's tabs (`alone`, tabs.ts), as each mirror runs: two tabs starting at once would otherwise both read
 * none and write two, and each would take the other's for storage emptied. */
export function startAlone<T>(
  alone: <R>(fn: () => Promise<R>) => Promise<R>,
  sentinel: Sentinel,
  read: () => Promise<T>,
  keep: (read: T) => Promise<void>,
): Promise<T> {
  return alone(async () => {
    const out = await read();
    if (!sentinel.gen) await keep(out);
    return out;
  });
}

/** What becomes of a media file whose bytes the tab read from storage (node/handles.ts), once storage was emptied
 * under the tab: memory never held its bytes, so it cannot be written back. Another tab may have written it back
 * (stored: read from storage again); else a live-synced project's cloud may have its very bytes (cloud: left there, as
 * the storage budget leaves a file, and brought again when played); else it is gone, and its stand-in is dropped from
 * memory, so the media state says it is missing instead of a file whose reads fail. */
export async function standIns(
  files: string[],
  o: { stored(abs: string): Promise<boolean>; cloud(abs: string): Promise<boolean>; drop(abs: string): void },
): Promise<{ stored: string[]; cloud: string[]; gone: string[] }> {
  const out = { stored: [] as string[], cloud: [] as string[], gone: [] as string[] };
  for (const f of files) {
    if (await o.stored(f).catch(() => false)) out.stored.push(f);
    else if (await o.cloud(f).catch(() => false)) out.cloud.push(f);
    else {
      o.drop(f);
      out.gone.push(f);
    }
  }
  return out;
}

/** Of the paths another tab told it wrote or removed, the project folders it removed (deleted, or moved to the Trash)
 * that this tab still holds (`holds`: read into memory or not yet): gone from storage, and nothing written in them
 * here that storage does not have (`changed`: since this tab's last mirror, or a write storage refused). This tab lets them go too, or it would go on listing a project the
 * person deleted, and write it back at its next mirror. */
export async function removedFolders(
  paths: string[],
  o: { holds(abs: string): boolean; stored(abs: string): Promise<boolean>; changed(abs: string): boolean },
): Promise<string[]> {
  const out: string[] = [];
  for (const abs of paths) if (o.holds(abs) && !o.changed(abs) && !(await o.stored(abs))) out.push(abs);
  return out;
}

/** Whether any of these paths is the folder or under it: what of a project this tab wrote that storage does not have
 * yet (store.ts: written since the last mirror, failed and tried again, or parked after its tries). */
export function writtenIn(dir: string, ...paths: Iterable<string>[]): boolean {
  for (const list of paths) for (const p of list) if (p === dir || p.startsWith(dir + '/')) return true;
  return false;
}
