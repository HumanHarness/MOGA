// Who a copy of a live-synced project is to its room, kept across its process ending (docs/decisions/sync.md#reconnect):
// its id, the last number it gave a change, and the change on its way. ops/live-copy.ts numbers each change here and
// waits until it is kept before sending it; a copy that starts again with it says hello as the same copy, so the room's
// answer says whether that change landed and fences a message still on the wire under that id (formal/sync Quit.cfg).
// Without a keep (a browser tab, whose storage the other tabs share) the id is new each start, as before.
import type { Change } from '../core/sync-patch.ts';
import { flightOf, unsureOf, type Flight, type Link } from './live-link.ts';
import type { CopyRecord } from './live-options.ts';

export class CopyKeep {
  /** Said on hello: the room names the copy by it and keeps the last of its numbers it applied. */
  readonly id: string;
  /** The last number this copy gave a change. */
  seq: number;
  /** The change on its way when this copy last stopped: unsure until the hello's answer, as after a dropped socket. */
  readonly restored?: Flight;
  private keep?: (c: CopyRecord) => Promise<void>;
  /** The kept record names a change on its way, to be cleared once its fate is known (settle). */
  private unsure: boolean;

  constructor(copy: CopyRecord | null | undefined, keep: ((c: CopyRecord) => Promise<void>) | undefined) {
    this.id = copy?.id ?? crypto.randomUUID();
    this.seq = copy?.seq ?? 0;
    this.keep = keep;
    if (copy?.unsure) this.restored = copy.unsure;
    this.unsure = !!copy?.unsure;
  }

  /** The next change, numbered and kept before it goes. */
  async next(changes: Change[]): Promise<Flight> {
    const flight: Flight = { seq: ++this.seq, changes };
    if (await this.put({ id: this.id, seq: flight.seq, unsure: flight })) this.unsure = true;
    return flight;
  }

  /** The hello's answer said the last number the room applied from this id: a kept record older than that (its last
   * write lost) numbers on from there, so its next change is not fenced as an old one. */
  heard(last: number | undefined) {
    if (typeof last === 'number') this.seq = Math.max(this.seq, last);
  }

  /** The kept change's fate is known (the link has none on its way): kept without it, before anything else the room
   * sent is written here, else a later value of another copy's would be taken for one made here on the next start. */
  async settle(link: Link) {
    if (!this.unsure || unsureOf(link) || flightOf(link)) return;
    this.unsure = false;
    await this.put({ id: this.id, seq: this.seq });
  }

  /** True once kept; a failure stops keeping for as long as this copy runs. */
  private async put(c: CopyRecord): Promise<boolean> {
    if (!this.keep) return false;
    try {
      await this.keep(c);
      return true;
    } catch {
      this.keep = undefined;
      return false;
    }
  }
}
