// Follow mode's rules, apart from the Studio so they are tested in Node: which of an agent's calls the preview follows
// (what it changes and where it looks, never a lint or a search), and when it moves on. A target stays on screen at
// least DWELL_MS; targets that come faster are not replayed one by one: the preview goes to the latest once the dwell is
// over. The person wins: a pick, a scrub, a tab switch or a press of play while the agent works pauses following until
// their next message (or a press of the toggle).

/** What it reads of call-touches.ts's touches and items (declared here so the tests run it in Node). */
type Touch = { composition: string; id: string; kind: 'read' | 'added' | 'edited' | 'removed' };
type Item = { kind: string; name: string; t?: number };

/** How long the preview stays on what it follows before it moves on (ms). */
export const DWELL_MS = 1500;

/** What the preview goes to: a composition, the elements to pick in it (several when one call changed several), the
 * moment a look asked for. */
export type Target = { composition: string; elements: string[]; t?: number; edit: boolean };

/** Operations that look at a moment: followed as a look. */
const LOOKS = new Set(['look', 'still']);
const opName = (name: string) => name.replace(/^mcp__moga__/, '');

/** What a call gives the preview to follow, from what it touched and named (call-touches.ts): an edit's composition
 * with the elements it added or changed, a look's composition at its moment (with the element it looked at), or
 * nothing (a lint, a search, a read of the document, a removal). */
export function targetOf(name: string, touches: Touch[], items: Item[]): Target | null {
  const changed = touches.filter((t) => t.kind === 'added' || t.kind === 'edited');
  if (changed.length) {
    const composition = changed[changed.length - 1]!.composition;
    return { composition, elements: changed.filter((t) => t.composition === composition).map((t) => t.id), edit: true };
  }
  if (!LOOKS.has(opName(name))) return null;
  const at = items.find((it) => it.kind === 'composition');
  if (!at) return null;
  const read = touches.filter((t) => t.kind === 'read' && t.composition === at.name).map((t) => t.id);
  return { composition: at.name, elements: read, ...(at.t === undefined ? {} : { t: at.t }), edit: false };
}

/** When targets are shown: the first at once, then none sooner than DWELL_MS after the one before; one that comes
 * during a dwell waits, and a newer one takes its place. */
export class Dwell {
  private shownAt = -Infinity;
  private waiting: Target | null = null;
  private readonly ms: number;
  constructor(ms = DWELL_MS) {
    this.ms = ms;
  }
  /** A new target at `now`: the one to show now, or null when it waits for the dwell to end. */
  push(t: Target, now: number): Target | null {
    if (now - this.shownAt >= this.ms) {
      this.waiting = null;
      this.shownAt = now;
      return t;
    }
    this.waiting = t;
    return null;
  }
  /** When the one waiting may show (ms from the epoch `now` counts from), or null when none waits. */
  dueAt(): number | null {
    return this.waiting ? this.shownAt + this.ms : null;
  }
  /** At `now`: the target that waited, once the dwell is over. */
  take(now: number): Target | null {
    if (!this.waiting || now - this.shownAt < this.ms) return null;
    const t = this.waiting;
    this.waiting = null;
    this.shownAt = now;
    return t;
  }
  /** Nothing waits any more (paused, or the turn ended). */
  clear() {
    this.waiting = null;
  }
}

/** Whether following goes on: it is on, the person has not taken over since their last message, and the preview is on
 * screen (follow never opens it). */
export const following = (s: { on: boolean; paused: boolean; previewShown: boolean }) => s.on && !s.paused && s.previewShown;

/** Whether a change on the preview was the person's (and so pauses following): anything the follower did not do itself
 * while a reply runs. Playback reaching its end stops by itself, which is not a press. */
export function takenOver(e: { kind: 'pick' | 'tab' | 'scrub' | 'play' | 'stop'; byFollow: boolean; running: boolean; atEnd?: boolean }): boolean {
  if (e.byFollow || !e.running) return false;
  if (e.kind === 'stop' && e.atEnd) return false;
  return true;
}
