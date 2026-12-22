// A reference machine of several projects open in one app (docs/decisions/frame-supply.md#windows), for the monkey in
// test/windows-monkey.test.ts. It is the design, not the product: nothing of it is built. It is
// formal/frame-supply/Windows.tla with what the model leaves out for size: three windows and a larger budget, so that a
// frame is taken from one of two others, and a window minimised while two more compete.
import { seeded } from './frame-supply.ts';

export { seeded };

/** The design's guards; the monkey turns each off to see its rule break. */
export type Guards = {
  /** the frame a shown window shows is never taken */
  floor: boolean;
  /** the focused window takes what another shown window read ahead */
  focus: boolean;
  /** a window that goes gives everything back */
  release: boolean;
  /** minimising keeps what was read, until someone needs it */
  lazy: boolean;
  /** a minimised window does not read ahead */
  quiet: boolean;
};

export const DESIGN: Guards = { floor: true, focus: true, release: true, lazy: true, quiet: true };

/** Each step and the action of formal/frame-supply/Windows.tla it stands for. */
export const ACTIONS = {
  show: 'Show',
  minimise: 'Minimise',
  unload: 'Unload',
  point: 'Point',
  toggle: 'Toggle',
  fill: 'Fill',
} as const;
export type Op = keyof typeof ACTIONS;
export type Step = [Op, number];
export const OPS = Object.keys(ACTIONS) as Op[];

const WINDOWS = 3;
const BUDGET = 4;

type Win = { state: 'shown' | 'min' | 'gone'; play: boolean; frame: number; ahead: number };

export class App {
  readonly g: Guards;
  wins: Win[] = Array.from({ length: WINDOWS }, () => ({ state: 'gone' as const, play: false, frame: 0, ahead: 0 }));
  focus = -1;
  /** the first rule a step itself broke (the rules about a change, not a state) */
  stepped: string | undefined;

  constructor(g: Guards) {
    this.g = g;
  }

  private free() {
    return BUDGET - this.wins.reduce((n, w) => n + w.frame + w.ahead, 0);
  }

  /** What was read ahead is taken only when nothing is free. */
  private takeAhead(v: Win) {
    if (this.free() > 0) this.stepped ??= 'KeptUntilNeeded';
    v.ahead--;
  }

  /** The frame a window shows: from what is free, else from what was read ahead (its own first), else from the frame a
   * minimised window kept. */
  private withFrame(w: Win) {
    if (w.frame) return true;
    if (this.free() <= 0) {
      const from = [w, ...this.wins].find((v) => v.ahead > 0);
      const kept = this.wins.find((v) => v.state === 'min' && v.frame);
      if (from) this.takeAhead(from);
      else if (kept) kept.frame = 0;
      else return false;
    }
    w.frame = 1;
    return true;
  }

  private focusAfter(i: number) {
    if (this.focus !== i) return;
    this.focus = this.wins.findIndex((w, k) => k !== i && w.state === 'shown');
  }

  step([op, a]: Step) {
    const i = a % WINDOWS;
    const w = this.wins[i];
    switch (op) {
      case 'show':
        if (w.state === 'shown' || !this.withFrame(w)) break;
        w.state = 'shown';
        this.focus = i;
        break;
      case 'minimise':
        if (w.state !== 'shown') break;
        w.state = 'min';
        this.focusAfter(i);
        if (!this.g.lazy && w.ahead) {
          if (this.free() > 0) this.stepped ??= 'KeptUntilNeeded';
          w.ahead = 0;
        }
        break;
      case 'unload':
        if (w.state === 'gone') break;
        w.state = 'gone';
        w.play = false;
        this.focusAfter(i);
        if (this.g.release) w.frame = w.ahead = 0;
        break;
      case 'point':
        if (w.state === 'shown') this.focus = i;
        break;
      case 'toggle':
        if (w.state !== 'gone') w.play = !w.play;
        break;
      case 'fill':
        this.fill(i);
        break;
    }
  }

  /** A playing window reads a frame ahead: from what is free; else from a minimised window, its read frames first and
   * then the one it kept; else, if it has the focus, from what another shown window read ahead. */
  private fill(i: number) {
    const w = this.wins[i];
    if (!w.play || w.ahead >= BUDGET - 1) return;
    if (!(w.state === 'shown' || (!this.g.quiet && w.state === 'min'))) return;
    if (w.state !== 'shown') this.stepped ??= 'MinReadsNothing';
    if (this.free() <= 0) {
      const others = this.wins.filter((v) => v !== w);
      const focused = this.focus === i;
      const ahead = others.find((v) => v.ahead > 0 && v.state === 'min') ?? (this.g.focus && focused ? others.find((v) => v.ahead > 0) : undefined);
      const kept = others.find((v) => v.frame && v.state === 'min') ?? (!this.g.floor && focused ? others.find((v) => v.frame) : undefined);
      if (ahead) this.takeAhead(ahead);
      else if (kept) kept.frame = 0;
      else return;
    }
    w.ahead++;
  }

  /** The first rule broken now, or nothing. */
  broken(): string | undefined {
    if (this.stepped) return this.stepped;
    if (this.free() < 0) return 'NoOver';
    if (this.focus >= 0 && this.wins[this.focus].state !== 'shown') return 'FocusShown';
    for (const w of this.wins) {
      if (w.state === 'shown' && !w.frame) return 'ShownKept';
      if (w.state === 'gone' && (w.frame || w.ahead)) return 'GoneHoldsNothing';
    }
    return undefined;
  }

  /** Left alone: the window with the focus, playing, reads until it has a frame ahead. */
  settle(): string | undefined {
    const w = this.wins[this.focus];
    if (w?.play) {
      this.fill(this.focus);
      if (!w.ahead) return this.broken() ?? 'FocusServed';
    }
    return this.broken();
  }
}

/** Walks the steps: answers the first rule broken and where, or nothing. */
export function walk(g: Guards, steps: readonly Step[]): { rule: string; at: number } | null {
  const m = new App(g);
  for (const [at, s] of steps.entries()) {
    m.step(s);
    const rule = m.broken();
    if (rule) return { rule, at };
  }
  const rule = m.settle();
  return rule ? { rule, at: steps.length } : null;
}

const OFTEN: Partial<Record<Op, number>> = { show: 3, fill: 5, toggle: 2 };
const DECK = OPS.flatMap((op) => Array<Op>(OFTEN[op] ?? 1).fill(op));

export function steps(random: () => number, n: number): Step[] {
  return Array.from({ length: n }, () => [DECK[Math.floor(random() * DECK.length)], Math.floor(random() * 12)] as Step);
}

/** Cuts a failing walk down: runs of steps are taken out, long runs first, until none can go while the same rule still
 * breaks. Every step is legal in every state, so any sub-walk is a walk. */
export function shrink(g: Guards, failing: readonly Step[], rule: string): Step[] {
  let now = [...failing];
  const breaks = (t: Step[]) => walk(g, t)?.rule === rule;
  for (let again = true; again;) {
    again = false;
    for (let size = Math.ceil(now.length / 2); size >= 1; size--) {
      for (let i = 0; i + size <= now.length;) {
        const without = [...now.slice(0, i), ...now.slice(i + size)];
        if (breaks(without)) {
          now = without;
          again = true;
        } else i++;
      }
    }
  }
  return now;
}

export const told = (t: readonly Step[]) => t.map(([op, a]) => `${op} ${a}`).join(', ');
