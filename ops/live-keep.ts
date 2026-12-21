// Who a copy of a live-synced project is to its room, kept across its process ending (docs/decisions/sync.md#reconnect):
// its id, the last number it gave a change, and the change on its way. ops/live-copy.ts numbers each change here and
// waits until it is kept before sending it; a copy that starts again with it says hello as the same copy, so the room's
// answer says whether that change landed and fences a message still on the wire under that id (formal/sync Quit.cfg).
// Without a keep (a browser tab, whose storage the other tabs share) the id is new each start, as before.
import fs from 'node:fs';
import path from 'node:path';
import { hasTsxParser, isBytes, type Bytes, type Change, type Lease, type Origin, type Files, type ToRoom } from '../core/sync-patch.ts';
import { needsProjectFiles, projectFont, unsupported } from './sync-kinds.ts';
import { flightOf, unsureOf, type Flight, type Link } from './live-link.ts';
import type { Agreed, CopyRecord, LiveSyncOptions } from './live-options.ts';
import { head } from './history.ts';
import { namedByRoom } from './live-sealed.ts';

/** How many asks run here a copy record keeps (the newest). */
const RAN_KEPT = 200;

/** A pre-1.0 copy could remember files without ever materializing them. On upgrade, keep its
 * other offline edits but request full state to recover missing files instead of sending deletions.
 * Once the copy has agreed as 1.0, missing files are again ordinary offline deletions. */
export function resumeFiles(dir: string, agreed: Agreed, lazy?: boolean) {
  const missing =
    agreed.projectFiles && agreed.projectSources ? [] : Object.keys(agreed.files).filter((f) => unsupported(f, agreed) && !fs.existsSync(path.join(dir, f)));
  const shadow = missing.length ? { ...agreed.files } : agreed.files;
  for (const f of missing) delete shadow[f];
  // A file still on its way, or deliberately left in the cloud, is not an offline edit.
  const fetching = new Map(Object.entries(agreed.fetching ?? {}));
  const away = new Map<string, Bytes>();
  if (lazy)
    for (const [f, v] of Object.entries(shadow))
      if (isBytes(v) && !needsProjectFiles(f) && !fetching.has(f) && !fs.existsSync(path.join(dir, f))) away.set(f, v);
  return { shadow, fetching, away, needState: !!missing.length };
}

/** A copy without a media mover cannot fetch binary project sources. */
export const support = (o: LiveSyncOptions) => ({ projectFiles: hasTsxParser(), projectSources: !!o.media });

/** What to measure offline edits against after a restart. */
export function agreement(
  o: LiveSyncOptions,
  rev: number,
  files: Files,
  base: Files | null,
  fetching: Map<string, Bytes>,
  recover: Set<string>,
  over: Record<string, string> = {},
): Agreed {
  return {
    ...support(o),
    ...(recover.size && { recover: [...recover] }),
    rev,
    files,
    ...(base && !Object.keys(files).length ? { base } : {}),
    ...(fetching.size ? { fetching: Object.fromEntries(fetching) } : {}),
    ...(Object.keys(over).length ? { fetchingOver: over } : {}),
  };
}

export class KeepFailed extends Error {
  constructor() {
    super('Unable to save the sync record. Check local storage and reconnect.');
  }
}

export class CopyKeep {
  /** A new copy or a copy upgrading a partial shadow needs the entire project. Every other
   * returning copy asks for changes since its revision. Both fence their last attempted write. */
  hello(o: LiveSyncOptions, rev?: number): ToRoom {
    return {
      t: 'hello',
      keepUncertain: true,
      ...(o.share ? { share: o.share } : { token: o.token() }),
      copy: this.id,
      seq: this.seq,
      keys: true,
      born: true,
      ...support(o),
      ...(rev === undefined ? {} : { rev }),
      ...(o.device ? { device: o.device } : {}),
      ...(o.fp ? { fp: o.fp } : {}),
      proc: this.proc,
    };
  }

  /** This run of the copy (a new id each start): a lease the room gave an earlier run ends with it (sync.md#chats). */
  readonly proc = crypto.randomUUID();
  /** The chat asks run here to their end, kept with the record. */
  private ran: string[];
  hasRun = (id: string) => this.ran.includes(id);
  /** A new process cannot inherit the old one's lease. The marker travels only
   * with the device record, including every flight and settlement. */
  private active?: CopyRecord['active'];
  interrupted?: CopyRecord['active'];
  private checkpoint() {
    return this.put({ id: this.id, seq: this.seq, ...(this.unsure ? { unsure: this.last } : {}) });
  }
  historyHead() {
    return head({ dir: this.dir })?.id ?? null;
  }
  async beginRun(run: NonNullable<CopyRecord['active']>) {
    this.active = run;
    if (await this.checkpoint()) return true;
    this.active = undefined;
    return false;
  }
  async toolsEnded(message: string, filesAtEnd: string[]) {
    if (this.active?.message !== message) return;
    this.active = { ...this.active, filesAtEnd };
    if (!(await this.checkpoint())) throw new KeepFailed();
  }
  async endRun(id: string) {
    if (this.active?.ask !== id) return;
    this.active = undefined;
    this.interrupted = undefined;
    await this.checkpoint();
  }
  /** Keeps that this device ran an ask, so a process after a crash never runs it again. */
  async keepRan(id: string) {
    if (this.hasRun(id)) return;
    this.ran = [...this.ran, id].slice(-RAN_KEPT);
    await this.checkpoint();
  }

  /** Said on hello: the room names the copy by it and keeps the last of its numbers it applied. */
  readonly id: string;
  /** The last number this copy gave a change. */
  seq: number;
  /** The change on its way when this copy last stopped: unsure until the hello's answer, as after a dropped socket. */
  readonly restored?: Flight;
  private keep?: (c: CopyRecord) => Promise<void>;
  /** The kept record names a change on its way, to be cleared once its fate is known (settle). */
  private unsure: boolean;
  /** The last change numbered, kept again with the record while it is unsure. */
  private last?: Flight;

  private readonly dir: string;
  constructor(dir: string, copy: CopyRecord | null | undefined, keep: ((c: CopyRecord) => Promise<void>) | undefined) {
    this.dir = dir;
    this.id = copy?.id ?? crypto.randomUUID();
    this.seq = copy?.seq ?? 0;
    this.ran = copy?.ran ?? [];
    this.active = this.interrupted = copy?.active;
    this.last = copy?.unsure;
    this.keep = keep;
    if (copy?.unsure) this.restored = copy.unsure;
    this.unsure = !!copy?.unsure;
  }

  // Keep font sheets with their faces and snapshot repairs together. Other media follow the documents
  // in the next change, carrying the same attribution when no new commit was made meanwhile.
  private later?: Origin;
  batch(all: Change[], o: LiveSyncOptions, recover: Set<string>, files?: string[], room: Files = {}) {
    // bytes the room names already (a file moved here) send nothing up, so they go with the rest: a move stays whole
    const bytes = (c: Change) => 'value' in c && isBytes(c.value) && !!o.media && !projectFont(c.file) && !recover.has(c.file) && !namedByRoom(room, c.value);
    const changes = all.some(bytes) && !all.every(bytes) ? all.filter((c) => !bytes(c)) : all;
    let from = changes.length ? o.origin?.(files) : undefined;
    if (from && !from.commits?.length && this.later) from = this.later;
    this.later = changes.length < all.length ? from : undefined;
    return { changes, from };
  }

  /** The next change, numbered and kept before it goes. */
  async next(changes: Change[], refactor?: Flight['refactor'], lease?: Lease): Promise<Flight> {
    const flight: Flight = { seq: ++this.seq, changes, ...(refactor ? { refactor } : {}), ...(lease ? { lease } : {}) };
    this.last = flight;
    this.unsure = true;
    if (this.keep && !(await this.checkpoint())) throw new KeepFailed();
    return flight;
  }

  /** The hello's answer said the last number the room applied from this id, and its fence when past this copy's own
   * (another process as the same copy, a kept record behind: hub/room.ts): numbered on from there, so the next change
   * is not ignored as an old one. */
  heard(last: number | undefined, fence?: number) {
    for (const n of [last, fence]) if (typeof n === 'number' && Number.isSafeInteger(n)) this.seq = Math.max(this.seq, n);
  }

  /** The kept change's fate is known (the link has none on its way): kept without it, before anything else the room
   * sent is written here, else a later value of another copy's would be taken for one made here on the next start. */
  async settle(link: Link) {
    if (!this.unsure || unsureOf(link) || flightOf(link)) return;
    // A concurrent turn checkpoint must queue behind this settlement
    // without putting the old flight back into the record.
    this.unsure = false;
    if (this.keep && !(await this.put({ id: this.id, seq: this.seq }))) throw new KeepFailed();
  }

  // The phone writes through asynchronously. A settlement or completion
  // must never overtake the preceding write of the same record.
  private writes = Promise.resolve();
  /** A failed lease save can be tried again after the storage error is resolved. */
  private async put(c: CopyRecord): Promise<boolean> {
    if (!this.keep) return false;
    const next = { ...c, ...(this.ran.length && { ran: this.ran }), ...(this.active && { active: this.active }) };
    const write = this.writes.then(async () => {
      if (!this.keep) return false;
      try {
        await this.keep(next);
        return true;
      } catch {
        return false;
      }
    });
    this.writes = write.then(() => {});
    return write;
  }
}
