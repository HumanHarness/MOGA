// What of the tab's projects is in browser storage, and what is only in this tab (#2046, docs/decisions/web.md#files).
// The tab keeps its projects in memory and mirrors them to the origin private file system (OPFS, store.ts). Three things
// leave a change only in this tab:
// - storage that cannot be opened at the start (no room for the tab's folder, or no OPFS): the tab starts in memory and
//   stores nothing this visit, so it never writes a fresh project over one it could not read;
// - a write storage refused (QuotaExceededError): tried again, parked, and kept in memory (store.ts failed);
// - a write the mirror has not stored yet (it runs after changes and every second).
// The status distinguishes pending writes from the first two (cloud_sync_status `local`: the Studio's 未保存到本机); the page asks before the tab
// closes while any of the three holds (leave-guard.ts). What the browser cleared is said too: since the last visit, from
// the page's mark of the projects storage held (kept outside OPFS, in localStorage, which a site's storage eviction in
// Chromium does not take); under the open tab, from the mirror's own file at the top of the folder (storage-loss.ts).
// Checked in formal/opfs/StorageLoss.tla and StorageTabs.tla.
import type { LocalCopy, LostProject } from '../../core/cloud-rpc.ts';

/** What the page hears: whether to ask before the tab closes, and the mark of the stored projects to keep for the next
 * start (none while the tab runs in memory: the last one stays). */
export type Heard = { unsaved: boolean; kept?: string };

type Dir = Pick<FileSystemDirectoryHandle, 'getDirectoryHandle' | 'getFileHandle'>;

export class Local {
  /** Why browser storage could not be opened at the start (the error's name), or null when it opened. */
  memory: string | null = null;
  /** The projects storage keeps, by name and cloud project (moga.ts): the mark the page keeps. */
  marks?: () => LostProject[];
  /** A project folder's name and cloud project (moga.ts), for one said as lost. */
  describe?: (dir: string) => LostProject;
  /** Each file whose last write storage refused, with the error's name. */
  private refused = new Map<string, string>();
  /** With the folder of each project lost under the open tab, to take it back when another tab writes it again. */
  private lost: (LostProject & { dir?: string })[] = [];
  /** When writes began that the mirror has not stored yet (ms, store.ts); none while it has them all. */
  private pending?: number;
  /** In memory: a change was made since the start (the empty project the tab starts with, and what the start itself
   * writes, listing it among the projects, are nothing to lose). */
  private changed = false;
  /** The start is done (moga.ts start): before, the projects are only partly known, no mark is made, and a write in
   * memory is the start's own. */
  private ready = false;
  private said: string | null = null;
  private listeners = new Set<(h: Heard) => void>();

  /** Opens the tab's folder in browser storage, made if it is not there; null, and the tab in memory, when it cannot be. */
  async open(top: () => Promise<Dir>, name: string): Promise<FileSystemDirectoryHandle | null> {
    try {
      return await (await top()).getDirectoryHandle(name, { create: true });
    } catch (err) {
      this.memory = (err as Error)?.name || String(err);
      this.emit();
      return null;
    }
  }

  /** A write storage refused: the file is only in this tab until a later write stores it. */
  refuse(abs: string, err: unknown) {
    const why = (err as Error)?.name || String(err);
    if (this.refused.get(abs) === why) return;
    this.refused.set(abs, why);
    this.emit();
  }
  /** A file (or a folder, removed) now as storage has it: whatever was refused at or under it is no longer only here;
   * `under` false, at it alone. */
  stored(abs: string, under = true) {
    let n = 0;
    for (const p of this.refused.keys()) if (p === abs || (under && p.startsWith(abs + '/'))) n += +this.refused.delete(p);
    if (n) this.emit();
  }
  /** Whether a write storage refused, at or under this path, is only in this tab. */
  refusedIn(dir: string): boolean {
    for (const p of this.refused.keys()) if (p === dir || p.startsWith(dir + '/')) return true;
    return false;
  }
  /** Whether a write waits for the mirror. */
  writing(pending: boolean) {
    if (pending && this.memory && this.ready) this.changed = true;
    if ((this.pending !== undefined) === pending) return;
    this.pending = pending ? Date.now() : undefined;
    this.emit();
  }
  /** A mirror wrote or removed these paths. A project's moga.json (made, renamed), a project folder removed, or a
   * record under a .moga folder (the rooms projects are linked to, their cloud saves) changes the mark. */
  mirrored(paths: string[]) {
    if (paths.some((p) => p.endsWith('/moga.json') || /\/(project|projects\/[^/]+)$/.test(p) || /\/\.moga\/([^/]+|sync\/rooms)\.json$/.test(p)))
      this.emit(true);
  }

  /** The start is done, its own writes made (moga.ts start): what the page hears from now on carries the mark, and in
   * memory a write from now on is a change to lose. */
  started() {
    this.ready = true;
    this.emit(true);
  }

  /** Whether the page should ask before the tab closes: a change is only in this tab. */
  unsaved(): boolean {
    // in memory nothing is ever mirrored: only a change made since the start counts
    if (this.memory) return this.changed;
    return this.pending !== undefined || this.refused.size > 0;
  }

  /** What the status says of a project's folder (cloud_sync_status local). */
  copy(dir: string): LocalCopy {
    const lost = this.lost.length
      ? { lost: this.lost.map((p) => ({ name: p.name, ...(p.room ? { room: p.room } : {}), ...(p.maybeOpen ? { maybeOpen: true } : {}) })) }
      : {};
    if (this.memory) return { state: 'memory', why: this.memory, ...lost };
    if (!this.refused.size) return { ...(this.pending === undefined ? { state: 'stored' } : { state: 'pending', since: this.pending }), ...lost };
    const d = dir.replace(/\/+$/, '');
    const files = [...this.refused.keys()].filter((p) => p.startsWith(d + '/')).map((p) => p.slice(d.length + 1));
    return { state: 'unsaved', files, elsewhere: this.refused.size - files.length, ...lost };
  }

  /** At the start: storage holds no project, while the last visit's mark says it held some. Those went, and are said. */
  lostAtStart(kept: string | null | undefined, storedAny: boolean): LostProject[] {
    if (storedAny || !kept) return [];
    try {
      const projects = (JSON.parse(kept) as { projects?: LostProject[] }).projects;
      if (Array.isArray(projects)) this.lose(projects.filter((p) => p && typeof p.name === 'string'));
    } catch {
      // a mark that does not read says nothing
    }
    return [...this.lost];
  }
  /** Projects storage no longer has and memory never read (emptied under the open tab), each with its folder. */
  lose(projects: (LostProject & { dir?: string })[]) {
    if (!projects.length) return;
    this.lost.push(...projects);
    this.emit();
  }
  /** A project said as lost under the open tab is in storage again: another tab that had it open wrote it back. */
  found(dir: string) {
    const n = this.lost.length;
    this.lost = this.lost.filter((p) => p.dir !== dir);
    if (this.lost.length !== n) this.emit();
  }

  /** The mark of the projects storage keeps, for the page to keep; none while the tab runs in memory. */
  mark(): string | undefined {
    if (this.memory || !this.marks || !this.ready) return undefined;
    return JSON.stringify({ projects: this.marks() });
  }

  onChange(f: (h: Heard) => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  /** Tells the page when what it would hear changed; `marked`: the mark may have. */
  private emit(marked = false) {
    if (!this.listeners.size) return;
    const was = this.said ? (JSON.parse(this.said) as Heard) : null;
    const kept = marked || !was ? this.mark() : was.kept;
    const h: Heard = kept === undefined ? { unsaved: this.unsaved() } : { unsaved: this.unsaved(), kept };
    const text = JSON.stringify(h);
    if (text === this.said) return;
    this.said = text;
    this.listeners.forEach((f) => f(h));
  }
}
