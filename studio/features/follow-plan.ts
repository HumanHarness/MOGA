// Follow mode's rules, apart from the Studio so they are tested in Node: what of a followed participant's presence the
// preview goes to (where they change and look, docs/decisions/studio.md#presence), and when it moves on. A target stays
// on screen at least DWELL_MS; targets that come faster are not replayed one by one: the preview goes to the latest once
// the dwell is over. The person wins: a pick, a scrub, a tab switch or a press of play while following pauses it.

/** What it reads of a participant (presence.tsx's Participant; declared here so the tests run it in Node). */
type Followed = {
  kind: 'person' | 'agent';
  state: 'here' | 'looking' | 'editing' | 'away';
  where?: { composition?: string; elements?: string[]; t?: number };
};

/** How long the preview stays on what it follows before it moves on (ms). */
export const DWELL_MS = 1500;

/** What the preview goes to: a composition, the elements to pick in it (several when one call changed several), the
 * moment they stopped at or a look asked for; playing from there when an agent is followed (its change shows moving),
 * paused when a person is (where they stopped is what they look at). */
export type Target = { composition: string; elements: string[]; t?: number; edit: boolean; play: boolean };

/** Where a followed participant is, as a target, or null when there is nowhere to go: away, on no composition, or an
 * agent naming only a composition while it does not change it (a lint, a read of the document: nothing to show). A
 * window that only switched tabs is followed there. */
export function targetOf(p: Followed): Target | null {
  const w = p.where;
  if (p.state === 'away' || !w?.composition) return null;
  const edit = p.state === 'editing';
  const elements = w.elements ?? [];
  if (p.kind === 'agent' && !edit && !elements.length && w.t === undefined) return null;
  return { composition: w.composition, elements, ...(w.t === undefined ? {} : { t: w.t }), edit, play: p.kind === 'agent' };
}

/** What to show as a followed participant moves, and the change waiting to land: an agent's change is followed once
 * its call has answered (the same place, said as looking again), so the frame shows the change and an element it added
 * is there to pick; anything else shows at once. `waiting` is the change said before, if any. */
export function nextTarget(p: Followed, waiting: Target | null): { show: Target | null; waiting: Target | null } {
  const t = targetOf(p);
  if (!t) return { show: null, waiting: null };
  if (p.kind === 'agent' && t.edit) return { show: null, waiting: t };
  if (waiting && targetKey(waiting) === targetKey(t)) return { show: { ...t, edit: true }, waiting: null };
  return { show: t, waiting: null };
}

/** The same target said again (a heartbeat, an edit's end at the same place) is not a new one. */
export const targetKey = (t: Target | null) => (t ? JSON.stringify([t.composition, t.elements, t.t ?? null]) : '');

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

/** Whether following goes on: someone is followed, the person has not taken over since, and the preview is on screen
 * (follow never opens it). */
export const following = (s: { on: boolean; paused: boolean; previewShown: boolean }) => s.on && !s.paused && s.previewShown;

/** Whether a change on the preview was the person's (and so pauses following): anything the follower did not do itself
 * while it follows someone. Playback reaching its end stops by itself, which is not a press. */
export function takenOver(e: { kind: 'pick' | 'tab' | 'scrub' | 'play' | 'stop'; byFollow: boolean; running: boolean; atEnd?: boolean }): boolean {
  if (e.byFollow || !e.running) return false;
  if (e.kind === 'stop' && e.atEnd) return false;
  return true;
}
