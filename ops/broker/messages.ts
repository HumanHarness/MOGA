// What a MOGA process and the broker say to each other about the device's memory (docs/decisions/frame-supply.md#broker):
// one JSON message a line, over a socket file or a named pipe only this user can open. A client speaks first. Within a
// version, a field unknown to the reader is ignored and none is ever given a new meaning.
import { CLASSES, type MemoryClass } from '../memory-classes.ts';

/** The lowest and the highest version of the protocol this MOGA speaks. */
export const SPEAKS: Versions = [1, 1];
export type Versions = [lowest: number, highest: number];

/** MiB held, by class. */
export type Held = Partial<Record<MemoryClass, number>>;

export type Hello = {
  op: 'hello';
  speaks: Versions;
  pid: number;
  /** the process that started it: work the serve started itself does not keep the serve from leaving */
  parent?: number;
  /** `window`: the Studio's native process, whose first UI_GIB every budget keeps for it already */
  role: 'window' | 'engine' | 'node';
  /** the least it can run on, and the most it will use, in MiB */
  least: number;
  most: number;
  holds: Held;
};

export type FromClient =
  | Hello
  /** `least`: it takes less than `mib`, down to this, rather than wait once nobody gives back more */
  | { op: 'ask'; id: number; class: MemoryClass; mib: number; least?: number }
  /** an ask still waiting is no longer wanted; one already lent comes back as `back` */
  | { op: 'drop'; id: number }
  /** given back, asked to or not */
  | { op: 'back'; class: MemoryClass; mib: number }
  /** what it holds of one class is of another now: a page kept for the next still, taken into use again */
  | { op: 'moved'; from: MemoryClass; to: MemoryClass; mib: number }
  /** what it holds, and what it measures of itself */
  | { op: 'holds'; holds: Held; measured?: number }
  | { op: 'bye' };

export type FromBroker =
  | { op: 'welcome'; version: number; term: number; budget: number }
  /** no connection: it speaks none of the client's versions */
  | { op: 'refused'; speaks: Versions }
  /** `mib` may be less than was asked for, never less than `least` */
  | { op: 'lent'; id: number; class: MemoryClass; mib: number; term: number }
  /** the ask stands and is answered once there is room */
  | { op: 'wait'; id: number }
  /** it can never be lent: more than the whole budget */
  | { op: 'never'; id: number; budget: number }
  /** `for`: the class it is wanted for */
  | { op: 'give'; class: MemoryClass; mib: number; for: MemoryClass }
  | { op: 'bye' };

const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
const isClass = (c: unknown): c is MemoryClass => (CLASSES as readonly unknown[]).includes(c);
const isHeld = (h: unknown): h is Held => !!h && typeof h === 'object' && Object.entries(h).every(([c, n]) => !isClass(c) || whole(n));

/** The version two ends speak: the highest both know, or undefined. */
export function shared(a: Versions, b: Versions): number | undefined {
  const version = Math.min(a[1], b[1]);
  return version >= Math.max(a[0], b[0]) ? version : undefined;
}

/** What a client said, or undefined for anything that is no message of this protocol. */
export function fromClient(line: string): FromClient | undefined {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (!m || typeof m !== 'object') return;
  const good = () => {
    switch (m.op) {
      case 'hello':
        return (
          Array.isArray(m.speaks) &&
          m.speaks.length === 2 &&
          m.speaks.every(whole) &&
          whole(m.pid) &&
          m.pid > 0 &&
          (m.parent === undefined || whole(m.parent)) &&
          ['window', 'engine', 'node'].includes(m.role as string) &&
          whole(m.least) &&
          whole(m.most) &&
          isHeld(m.holds)
        );
      case 'ask':
        return whole(m.id) && isClass(m.class) && whole(m.mib) && m.mib > 0 && (m.least === undefined || (whole(m.least) && m.least > 0 && m.least <= m.mib));
      case 'drop':
        return whole(m.id);
      case 'back':
        return isClass(m.class) && whole(m.mib);
      case 'moved':
        return isClass(m.from) && isClass(m.to) && whole(m.mib);
      case 'holds':
        return isHeld(m.holds) && (m.measured === undefined || whole(m.measured));
      case 'bye':
        return true;
      default:
        return false;
    }
  };
  return good() ? (m as FromClient) : undefined;
}
