// The frame supply's design as a small machine a monkey can walk (docs/decisions/frame-supply.md): a composition of a
// few frames with an <Html> page in it, drawn, kept in memory, baked, written to disk and exported, while it is edited,
// undone, switched, its file replaced, its page tuned, memory and disk run short, files are damaged and processes die.
// No GPU, no window, no files: the pictures are names of what they show, so a wrong one is seen at once.
// formal/frame-supply holds the same rules for TLC (ACTIONS below maps each step to its action there); this machine has
// what the model leaves out: several frames, undo back to a picture already kept, a playhead, a disk budget, slow and
// refused writes, the account's classes inside one walk.
// Each guard turns one part of the design off, as the model's switches do; test/frame-supply-monkey.test.ts checks the
// monkey then finds the rule it breaks.

export type Guards = {
  /** a page's answer names what it was asked for, and one for something else is dropped */
  tagged: boolean;
  /** dropping an answer wakes the view, which asks again */
  reask: boolean;
  /** a frame is kept or baked only with its page at its time */
  whole: boolean;
  /** a bake is kept under the key it started with */
  keyAtStart: boolean;
  /** a write counts once the store says it took those bytes */
  receipt: boolean;
  /** a file read back is checked before it is used */
  verify: boolean;
  /** a file is written beside its name and moved into place */
  atomic: boolean;
  /** an export draws its own frames */
  exportOwn: boolean;
  /** work for later gives back when the account runs short */
  giveBack: boolean;
  /** a dead process's holdings are dropped */
  sweep: boolean;
  /** every holding is said, the ration included */
  said: boolean;
  /** a frame's name says at what quality it was drawn: a preview's resolution, or an export's */
  quality: boolean;
};
export const DESIGN: Guards = {
  tagged: true,
  reask: true,
  whole: true,
  keyAtStart: true,
  receipt: true,
  verify: true,
  atomic: true,
  exportOwn: true,
  giveBack: true,
  sweep: true,
  said: true,
  quality: true,
};

/** The steps, each with the action of formal/frame-supply it stands for (FrameSupply.tla unless it says Lending). */
export const ACTIONS = {
  play: 'Edit (the frame wanted changes)',
  pause: '-',
  tick: 'DrawWhole | DrawPart | ShowKept',
  seek: 'Edit (the frame wanted changes)',
  draw: 'DrawWhole | DrawPart | ShowKept',
  edit: 'Edit',
  undo: 'Edit (back to a generation already kept)',
  switch: 'Edit',
  replace: 'Edit',
  tune: 'Edit',
  res: 'Quality.tla Switch',
  answer: 'PageAnswer',
  bake: 'BakeStart',
  baked: 'BakeEnd',
  stop: 'BakeStop',
  write: 'WriteStart',
  io: 'WriteLand | WriteLost',
  stored: 'WriteAnswer',
  full: 'WriteLost (the disk has no room)',
  rot: 'Rot',
  read: 'Read',
  short: 'GiveWay; Lending Yield',
  export: 'ExportStart; Lending Claim, Confirm, OnRation',
  frame: 'ExportFrame',
  cancel: 'Lending Release',
  crash: 'Crash; Lending Crash, Forget',
  killed: 'Lending Crash, Forget',
} as const;
export type Op = keyof typeof ACTIONS;
export type Step = [Op, number];
export const OPS = Object.keys(ACTIONS) as Op[];

type Picture = { key: string; doc: string; page: string | null; f: number; q: string };
type Holding = { pid: number; cls: 'asked' | 'later'; units: number; what: string };
type Write = { key: string; frame: Picture; landed: boolean; lost: boolean; hold: Holding };

const FRAMES = 4;
/** Whole frames the disk keeps. */
const DISK = 6;
/** Writes on their way at once (IN_FLIGHT). */
const IN_FLIGHT = 3;
const JUNK = 'junk';

export class Supply {
  g: Guards;
  // the document
  comp = 0;
  revs = [0, 0];
  past: number[][] = [];
  nextRev = 1;
  asset = 0;
  pageRev = 0;
  head = 0;
  playing = false;
  // the preview
  dirty = true;
  held: { shows: string; as: string } | null = null;
  flight: { tag: string; f: number } | null = null;
  screen: { doc: string; page: string | null; at: string; exact: boolean; q: string; for: string } | null = null;
  /** The resolution the preview is set to, as a share of the composition's. */
  scale = 1;
  mem = new Map<string, Picture>();
  baking: { key: string; doc: string; page: string; f: number; q: string; hold: Holding } | null = null;
  // the disk
  disk = new Map<string, { state: 'whole' | 'part' | 'rot'; frame: Picture }>();
  writes: Write[] = [];
  acked = new Set<string>();
  noRoom = false;
  // the account
  budget = 6;
  holdings: Holding[] = [];
  preview = 1;
  exporter = 2;
  nextPid = 3;
  rationed = false;
  // the export
  exp: { doc: string; page: string; next: number; hold: Holding | null } | null = null;
  kept = new Map<string, Picture>();
  /** The first rule broken, if any. */
  broke: string | null = null;

  constructor(g: Guards) {
    this.g = g;
  }

  doc = () => `${this.comp}.${this.revs[this.comp]}.${this.asset}`;
  pageOf = (f: number) => `${this.comp}.${this.pageRev}.${this.asset}/${f}`;
  /** The quality the preview draws at now; an export's is 'x'. */
  want = () => `p${this.scale}`;
  base = (f: number) => `${this.doc()}|${this.pageOf(f)}`;
  named = (base: string, q: string) => (this.g.quality ? `${base}|${q}` : base);
  key = (f: number, q = this.want()) => this.named(this.base(f), q);
  private fail(rule: string) {
    this.broke ??= rule;
  }

  // ---- the account ----
  private used = () => this.holdings.reduce((n, h) => n + h.units, 0);
  private drop(h: Holding) {
    const i = this.holdings.indexOf(h);
    if (i >= 0) this.holdings.splice(i, 1);
  }
  /** Lets work for later go: the bake, then writes on their way, then frames kept, the one used longest ago first. */
  private shed(need: number) {
    if (!this.g.giveBack) return;
    while (this.used() + need > this.budget) {
      if (this.baking) {
        this.drop(this.baking.hold);
        this.baking = null;
        continue;
      }
      // a write on its way is dropped with its buffer: its file, if it landed, is whole but not counted
      const w = this.writes.pop();
      if (w) {
        this.drop(w.hold);
        continue;
      }
      const first = this.mem.keys().next();
      if (first.done) return;
      this.evict(first.value);
    }
  }
  private evict(key: string) {
    this.mem.delete(key);
    const h = this.holdings.find((x) => x.what === `mem:${key}`);
    if (h) this.drop(h);
  }
  private borrow(pid: number, cls: Holding['cls'], units: number, what: string): Holding | null {
    if (this.used() + units > this.budget && cls === 'asked') this.shed(units);
    if (this.used() + units > this.budget) return null;
    const h = { pid, cls, units, what };
    this.holdings.push(h);
    return h;
  }

  // ---- the preview ----
  private admit(p: Picture) {
    if (this.mem.has(p.key)) return void this.mem.set(p.key, p);
    const h = this.borrow(this.preview, 'later', 1, `mem:${p.key}`);
    if (h) this.mem.set(p.key, p);
  }
  private draw() {
    const f = this.head;
    const key = this.key(f);
    this.dirty = false;
    const q = this.want();
    const at = this.base(f);
    // its own, or at the composition's own size an export's
    const hit = this.mem.get(key) ?? (this.scale === 1 || !this.g.quality ? this.kept.get(this.key(f, 'x')) : undefined);
    if (hit) return void (this.screen = { doc: hit.doc, page: hit.page, at, exact: true, q: hit.q, for: q });
    const want = this.pageOf(f);
    if (this.held?.as === want) {
      this.screen = { doc: this.doc(), page: this.held.shows, at, exact: true, q, for: q };
      return this.admit({ key, doc: this.doc(), page: this.held.shows, f, q });
    }
    this.screen = { doc: this.doc(), page: this.held?.shows ?? null, at, exact: false, q, for: q };
    this.flight ??= { tag: want, f };
    if (!this.g.whole) this.admit({ key, doc: this.doc(), page: this.held?.shows ?? null, f, q });
  }
  private answer() {
    const a = this.flight;
    if (!a) return;
    this.flight = null;
    const want = this.pageOf(this.head);
    if (this.g.tagged) {
      if (a.tag === want) {
        this.held = { shows: a.tag, as: a.tag };
        this.dirty = true;
      } else if (this.g.reask) this.dirty = true;
      return;
    }
    // matched by page and frame number alone
    this.held = { shows: a.tag, as: a.f === this.head ? want : a.tag };
    this.dirty = true;
  }
  private crash() {
    for (const w of this.writes)
      if (!w.landed && !w.lost && !this.g.atomic && !this.disk.has(w.key)) this.disk.set(w.key, { state: 'part', frame: junk(w.key) });
    this.writes = [];
    this.mem.clear();
    this.acked.clear();
    this.held = null;
    this.flight = null;
    this.baking = null;
    this.screen = null;
    this.playing = false;
    this.dirty = true;
    const dead = this.preview;
    this.preview = this.nextPid++;
    if (this.g.sweep) this.holdings = this.holdings.filter((h) => h.pid !== dead);
  }

  /** One step; a step that cannot happen now does nothing, so a walk with steps taken out is still a walk. */
  step([op, a]: Step) {
    switch (op) {
      case 'play':
        this.playing = true;
        break;
      case 'pause':
        this.playing = false;
        break;
      case 'tick':
        if (this.playing) this.head = (this.head + 1) % FRAMES;
        this.draw();
        break;
      case 'seek':
        this.head = a % FRAMES;
        this.dirty = true;
        break;
      case 'draw':
        this.draw();
        break;
      case 'edit':
        this.past.push([...this.revs]);
        this.revs[this.comp] = this.nextRev++;
        this.dirty = true;
        break;
      case 'undo': {
        const was = this.past.pop();
        if (was) this.revs = was;
        this.dirty = true;
        break;
      }
      case 'switch':
        this.comp = 1 - this.comp;
        this.dirty = true;
        break;
      case 'replace':
        this.asset++;
        this.dirty = true;
        break;
      case 'res':
        this.scale = this.scale === 1 ? 0.25 : 1;
        this.dirty = true;
        break;
      case 'tune':
        this.pageRev++;
        this.dirty = true;
        break;
      case 'answer':
        this.answer();
        break;
      case 'bake': {
        if (this.baking || this.playing) break;
        const f = a % FRAMES;
        const hold = this.borrow(this.preview, 'later', 1, 'bake');
        if (hold) this.baking = { key: this.key(f), doc: this.doc(), page: this.pageOf(f), f, q: this.want(), hold };
        break;
      }
      case 'baked': {
        const b = this.baking;
        if (!b) break;
        this.baking = null;
        this.drop(b.hold);
        // its page did not come in time (exactly() gave up)
        const late = a % 3 === 0;
        if (late && this.g.whole) break;
        this.admit({ key: this.g.keyAtStart ? b.key : this.key(b.f), doc: b.doc, page: late ? null : b.page, f: b.f, q: b.q });
        break;
      }
      case 'stop':
        if (this.baking) this.drop(this.baking.hold);
        this.baking = null;
        break;
      case 'write': {
        if (this.writes.length >= IN_FLIGHT) break;
        const next = [...this.mem.values()].find((p) => !this.acked.has(p.key) && !this.writes.some((w) => w.key === p.key));
        if (!next) break;
        const hold = this.borrow(this.preview, 'later', 1, `write:${next.key}`);
        if (hold) this.writes.push({ key: next.key, frame: next, landed: false, lost: false, hold });
        break;
      }
      case 'io': {
        const w = this.writes.find((x) => !x.landed && !x.lost);
        if (!w) break;
        if (this.noRoom || a % 4 === 0) w.lost = true;
        else {
          w.landed = true;
          this.disk.delete(w.key);
          this.disk.set(w.key, { state: 'whole', frame: w.frame });
          // past its budget the frame written longest ago goes, never one on its way
          for (const k of this.disk.keys()) {
            if (this.disk.size <= DISK) break;
            if (this.writes.some((x) => x.key === k)) continue;
            this.disk.delete(k);
            this.acked.delete(k);
          }
        }
        break;
      }
      case 'stored': {
        const i = this.writes.findIndex((x) => x.landed || x.lost);
        if (i < 0) break;
        const [w] = this.writes.splice(i, 1);
        this.drop(w!.hold);
        if (w!.landed || (!this.g.receipt && this.disk.has(w!.key))) {
          if (!w!.landed) this.fail('AckIsReal');
          this.acked.add(w!.key);
        }
        break;
      }
      case 'full':
        this.noRoom = a % 2 === 0;
        break;
      case 'rot': {
        const keys = [...this.disk.keys()];
        if (keys.length) this.disk.set(keys[a % keys.length]!, { state: 'rot', frame: junk(keys[a % keys.length]!) });
        break;
      }
      case 'read': {
        // the frame under the playhead first, then any other kept on disk (reading ahead)
        const rest = [...this.disk.keys()].filter((k) => !this.mem.has(k));
        const key = rest.includes(this.key(this.head)) ? this.key(this.head) : rest[a % (rest.length || 1)];
        const file = key === undefined ? undefined : this.disk.get(key);
        if (key === undefined || !file) break;
        if (file.state === 'whole' || !this.g.verify) {
          this.admit(file.frame);
          // a file read and checked is as good as one the store answered for
          this.acked.add(key);
        } else {
          this.disk.delete(key);
          this.acked.delete(key);
        }
        break;
      }
      case 'short':
        this.budget = 1 + (a % 6);
        this.shed(0);
        break;
      case 'export': {
        if (this.exp) break;
        let hold = this.borrow(this.exporter, 'asked', 2, 'export');
        // nothing fits and nothing for later is left to give back: it goes on with the ration, said like any holding
        if (!hold && !this.rationed && !this.holdings.some((h) => h.cls === 'later')) {
          this.rationed = true;
          if (this.g.said) this.holdings.push((hold = { pid: this.exporter, cls: 'asked', units: 1, what: 'ration' }));
          this.exp = { doc: this.doc(), page: `${this.comp}.${this.pageRev}.${this.asset}`, next: 0, hold };
        } else if (hold) this.exp = { doc: this.doc(), page: `${this.comp}.${this.pageRev}.${this.asset}`, next: 0, hold };
        break;
      }
      case 'frame': {
        const e = this.exp;
        if (!e) break;
        const f = e.next++;
        const key = this.named(`${e.doc}|${e.page}/${f}`, 'x');
        const own: Picture = { key, doc: e.doc, page: `${e.page}/${f}`, f, q: 'x' };
        // a frame kept under an export's name may be read; whatever else is kept for the frame may not
        const taken = this.g.exportOwn ? this.mem.get(key) : [...this.mem.values()].find((p) => p.f === f);
        const out = taken ?? own;
        if (out.doc !== e.doc || out.page !== `${e.page}/${f}` || out.q !== 'x') this.fail('ExportExact');
        if (!taken) this.kept.set(key, own);
        if (e.next === FRAMES) this.endExport();
        break;
      }
      case 'cancel':
        this.endExport();
        break;
      case 'crash':
        this.crash();
        break;
      case 'killed': {
        const dead = this.exporter;
        this.exporter = this.nextPid++;
        this.exp = null;
        this.rationed = false;
        if (this.g.sweep) this.holdings = this.holdings.filter((h) => h.pid !== dead);
        break;
      }
    }
    this.check();
  }
  private endExport() {
    if (this.exp?.hold) this.drop(this.exp.hold);
    if (this.exp) this.rationed = false;
    this.exp = null;
  }

  /** The rules that hold after every step. */
  private check() {
    const right = (p: Picture) => this.named(`${p.doc}|${p.page}`, p.q) === p.key;
    const s = this.screen;
    if (s?.exact && `${s.doc}|${s.page}` !== s.at) this.fail('ShownHonest');
    if (s?.exact && s.q !== s.for && !(s.for === 'p1' && s.q === 'x')) this.fail('ShownSharp');
    for (const p of this.mem.values()) if (!right(p)) this.fail('CacheSound');
    for (const d of this.disk.values()) if (d.state === 'whole' && !right(d.frame)) this.fail('DiskSound');
    if (this.holdings.some((h) => h.pid !== this.preview && h.pid !== this.exporter)) this.fail('DeadHolding');
    if (this.used() > this.budget && this.holdings.some((h) => h.cls === 'later')) this.fail('LaterGivesWay');
    if (this.exp && !this.exp.hold) this.fail('Told');
    if (this.writes.length > IN_FLIGHT || this.disk.size > DISK + IN_FLIGHT) this.fail('Bounded');
    for (const p of this.mem.values()) if (!this.holdings.some((h) => h.what === `mem:${p.key}`)) this.fail('Told');
  }

  /** Left alone, the screen settles on the exact frame: answers land, the view draws when woken. */
  settles(): boolean {
    for (let i = 0; i < 8; i++) {
      if (this.screen?.exact && this.screen.at === this.base(this.head) && this.screen.for === this.want() && !this.dirty) return true;
      if (this.flight) this.step(['answer', 0]);
      if (this.dirty) this.step(['draw', 0]);
    }
    return !!this.screen?.exact && this.screen.at === this.base(this.head) && this.screen.for === this.want();
  }
}

const junk = (key: string): Picture => ({ key, doc: JUNK, page: JUNK, f: 0, q: JUNK });

/** Walks `steps` under `g`: the rule it broke and where, or null. `Settles` is checked once the walk ends. */
export function walk(g: Guards, steps: readonly Step[]): { rule: string; at: number } | null {
  const s = new Supply(g);
  for (let i = 0; i < steps.length; i++) {
    s.step(steps[i]!);
    if (s.broke) return { rule: s.broke, at: i };
  }
  if (!s.settles()) return { rule: s.broke ?? 'Settles', at: steps.length };
  return s.broke ? { rule: s.broke, at: steps.length } : null;
}

/** A repeatable random source (mulberry32, as test/large-project.ts has it; that file loads the whole ops tree). */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** The steps a frame takes on its way to the screen and the disk come up more often, or few walks would get far. */
const OFTEN: Partial<Record<Op, number>> = { draw: 4, answer: 4, tick: 2, write: 3, io: 3, stored: 3, read: 3, rot: 2, short: 2 };
const DECK = OPS.flatMap((op) => Array<Op>(OFTEN[op] ?? 1).fill(op));

/** What tends to come next: half the time a step is followed by the one that finishes what it began. */
const NEXT: Partial<Record<Op, Op>> = { draw: 'answer', answer: 'draw', write: 'io', io: 'stored', bake: 'baked', export: 'frame', rot: 'read' };

/** `n` random steps. */
export function steps(random: () => number, n: number): Step[] {
  const out: Step[] = [];
  for (let i = 0; i < n; i++) {
    const next = i ? NEXT[out[i - 1]![0]] : undefined;
    const op = next && random() < 0.5 ? next : DECK[Math.floor(random() * DECK.length)]!;
    out.push([op, Math.floor(random() * 100)]);
  }
  return out;
}

/** A short walk that still breaks `rule`: runs of steps taken out while it does, long runs first, until none can go,
 * so a failure of hundreds of steps reads as the few that matter. */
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
