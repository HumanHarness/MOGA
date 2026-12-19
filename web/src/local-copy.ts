// What of the tab's projects is in browser storage, and what is only in this tab (#2046, docs/decisions/web.md#files).
// The tab keeps its projects in memory and mirrors them to the origin private file system (OPFS, store.ts). Three things
// leave a change only in this tab:
// - storage that cannot be opened at the start (no room for the tab's folder, or no OPFS): the tab starts in memory and
//   stores nothing this visit, so it never writes a fresh project over one it could not read;
// - a write storage refused (QuotaExceededError): tried again, parked, and kept in memory (store.ts failed);
// - a write the mirror has not stored yet (it runs after each operation and every second).
// The status says the first two (cloud_sync_status `local`: the Studio's 未保存到本机); the page asks before the tab
// closes while any of the three holds (leave-guard.ts). What the browser cleared is said too: since the last visit, from
// the page's mark of the projects storage held (kept outside OPFS, in localStorage, which a site's storage eviction in
// Chromium does not take); under the open tab, from the mirror's own file at the top of the folder (SENTINEL) gone.
// Checked in formal/opfs/StorageLoss.tla.
import type { LocalCopy, LostProject } from '../../core/cloud-rpc.ts';

/** A file at the top of the tab's folder in browser storage, written once storage opens: gone, the browser emptied
 * storage under the open tab, and the mirror writes every file in memory again (store.ts). */
export const SENTINEL = '.moga-kept';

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
  private lost: LostProject[] = [];
  /** A write since the start the mirror has not stored yet (store.ts). */
  private pending = false;
  /** In memory: a change was made since the start (the empty project the tab starts with is nothing to lose). */
  private changed = false;
  /** The start has read storage: before, the projects are only partly known, and no mark is made. */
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
  /** A file (or a folder, removed) now as storage has it: whatever was refused at or under it is no longer only here. */
  stored(abs: string) {
    let n = 0;
    for (const p of this.refused.keys()) if (p === abs || p.startsWith(abs + '/')) n += +this.refused.delete(p);
    if (n) this.emit();
  }
  /** Whether a write waits for the mirror. */
  writing(pending: boolean) {
    if (pending && this.memory) this.changed = true;
    if (this.pending === pending) return;
    this.pending = pending;
    this.emit();
  }
  /** A mirror wrote or removed these paths. A project's moga.json (made, renamed), a project folder removed, or a
   * record under a .moga folder (the rooms projects are linked to, their cloud saves) changes the mark. */
  mirrored(paths: string[]) {
    if (paths.some((p) => p.endsWith('/moga.json') || /\/(project|projects\/[^/]+)$/.test(p) || /\/\.moga\/([^/]+|sync\/rooms)\.json$/.test(p)))
      this.emit(true);
  }

  /** The start is done: what the page hears from now on carries the mark. */
  started() {
    this.ready = true;
    this.emit(true);
  }

  /** Whether the page should ask before the tab closes: a change is only in this tab. */
  unsaved(): boolean {
    return this.pending || this.refused.size > 0 || (!!this.memory && this.changed);
  }

  /** What the status says of a project's folder (cloud_sync_status local). */
  copy(dir: string): LocalCopy {
    const lost = this.lost.length ? { lost: [...this.lost] } : {};
    if (this.memory) return { state: 'memory', why: this.memory, ...lost };
    if (!this.refused.size) return { state: 'stored', ...lost };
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
  /** Projects storage no longer has and memory never read (emptied under the open tab). */
  lose(projects: LostProject[]) {
    if (!projects.length) return;
    this.lost.push(...projects);
    this.emit();
  }

  /** Whether the browser emptied storage under the open tab: the mirror's own file is gone. */
  async emptied(root: Dir): Promise<boolean> {
    try {
      await root.getFileHandle(SENTINEL);
      return false;
    } catch (err) {
      return (err as Error)?.name === 'NotFoundError';
    }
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
