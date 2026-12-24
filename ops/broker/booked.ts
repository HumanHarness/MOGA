// What the broker has on its book for one client, kept by that client (docs/decisions/frame-supply.md#broker). A holding
// may have been lent by this broker, by one before it or be taken by the files, and the broker may have heard of it in a
// `hello`; so what goes back is not told from the holding but from the two sums. engine/src/memory/device/broker.rs is
// the engine's.
import { CLASSES, type MemoryClass } from '../memory-classes.ts';
import type { FromClient, Held } from './messages.ts';

export class Booked {
  private book: Record<MemoryClass, number>;

  /** `holds`: what the `hello` says. */
  constructor(holds: Held = {}) {
    this.book = Object.fromEntries(CLASSES.map((c) => [c, holds[c] ?? 0])) as Record<MemoryClass, number>;
  }

  lent(cls: MemoryClass, mib: number): void {
    this.book[cls] += mib;
  }

  /** MiB on the book past what is held. */
  over(held: Held): number {
    return Math.max(
      0,
      CLASSES.reduce((n, c) => n + this.book[c] - (held[c] ?? 0), 0),
    );
  }

  /** What to say so that the book is of `held`: what went is given back, the least pressing first, what is of another
   * class now is moved, and what was taken by the files is only said. */
  settle(held: Held): FromClient[] {
    const says: FromClient[] = [];
    const past = (c: MemoryClass) => this.book[c] - (held[c] ?? 0);
    let gone = this.over(held);
    for (const cls of [...CLASSES].reverse()) {
      const mib = Math.min(gone, past(cls));
      if (mib <= 0) continue;
      gone -= mib;
      this.book[cls] -= mib;
      says.push({ op: 'back', class: cls, mib });
    }
    for (const from of CLASSES)
      for (const to of CLASSES) {
        const mib = Math.min(past(from), -past(to));
        if (mib <= 0) continue;
        this.book[from] -= mib;
        this.book[to] += mib;
        says.push({ op: 'moved', from, to, mib });
      }
    says.push({ op: 'holds', holds: held });
    return says;
  }
}
