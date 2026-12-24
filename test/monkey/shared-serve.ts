// A reference machine of the shared `moga serve` (docs/decisions/shared-serve.md), for the monkey in
// test/shared-serve-monkey.test.ts. It is the design, not the product: nothing of it is built. It puts the two models
// of formal/shared-serve in one walk and adds what they leave out: three agents, two projects with a file each, an
// edit through MOGA and a write with the agent's own tools to the same file, a serve that dies between an operation's
// read and its write, notices the system does not give, files left that do not parse, and a git lock that comes and goes
// or stays.
import { seeded } from './frame-supply.ts';

export { seeded };

/** The design's guards; the monkey turns each off to see its rule break. */
export type Guards = {
  /** a serve starts only while none holds the lock */
  oneLock: boolean;
  /** a call carries an id the history keeps: one already committed is answered and not made again */
  byId: boolean;
  /** the answer is sent after the commit */
  commitFirst: boolean;
  /** each connection has its own current project */
  perSession: boolean;
  /** a call names its project, and sent again it is the same call */
  carried: boolean;
  /** the serve looks at a file's stamp on a timer, heard or not */
  poll: boolean;
  /** a serve that starts compares the files with the history */
  startLook: boolean;
  /** a content is taken only when it is no longer being written */
  settled: boolean;
  /** a settled content that does not parse is recorded all the same */
  keepBroken: boolean;
  /** the preview and the room are given only what parses */
  parses: boolean;
  /** a git lock holds a taking back for one look, not for ever */
  lockBound: boolean;
  /** the preview and the room are given what was recorded */
  oneSource: boolean;
  /** a writer nobody saw is recorded as outside */
  noGuess: boolean;
  /** an operation writes only over the content it read */
  compare: boolean;
};

export const DESIGN: Guards = {
  oneLock: true,
  byId: true,
  commitFirst: true,
  perSession: true,
  carried: true,
  poll: true,
  startLook: true,
  settled: true,
  keepBroken: true,
  parses: true,
  lockBound: true,
  oneSource: true,
  noGuess: true,
  compare: true,
};

/** Each step and the action of formal/shared-serve it stands for ('-': the models have no such action). */
export const ACTIONS = {
  start: 'Serve.tla Start; Watch.tla Start',
  race: 'Serve.tla Start, twice in one step',
  crash: 'Serve.tla Crash; Watch.tla Crash',
  connect: 'Serve.tla Connect',
  cut: 'Serve.tla Cut',
  use: 'Serve.tla Switch',
  call: 'Serve.tla Send',
  again: 'Serve.tla Lost, Send',
  read: 'Watch.tla OpRead',
  write: 'Serve.tla Apply; Watch.tla OpWrite',
  answer: 'Serve.tla Answer',
  begin: 'Watch.tla Begin',
  end: 'Watch.tla End',
  name: 'Watch.tla Name',
  look: 'Watch.tla Look',
  show: 'Watch.tla Show',
  send: 'Watch.tla Send',
  lock: '- (Watch.tla has the lock there from the start and for ever, or never; here git takes it and gives it back or not)',
} as const;
export type Op = keyof typeof ACTIONS;
export type Step = [Op, number];
export const OPS = Object.keys(ACTIONS) as Op[];

const AGENTS = 3;
/** The agent of a Studio chat, whose own tool calls MOGA sees; the others are outside, and only their files are seen. */
const CHAT = 0;
const PROJECTS = 2;

type Call = { id: number; target: number; state: 'sent' | 'again' };
type Agent = { conn: number; want: number; call: Call | null; told: Set<number> };
/** A call a serve has: what it read of the file, whether it made it, whether it answered. */
type Held = { serve: number; agent: number; id: number; base: number | null; made: boolean; answered: boolean };
type Commit = { v: number; by: string; id?: number };
/** A project's one file, and what the serve, the preview and the room have of it. */
type File = {
  disk: { v: number; whole: boolean; by: string };
  history: Commit[];
  named: Set<number>;
  stamp: { v: number; whole: boolean } | null;
  heard: boolean;
  /** `.git/index.lock` lies in the project, and whether a taking was already put off for it */
  lock: boolean;
  waited: boolean;
  preview: number;
  room: number;
};

export class Shared {
  readonly g: Guards;
  serves: number[] = [];
  incs = 0;
  values = 0;
  ids = 0;
  agents: Agent[] = Array.from({ length: AGENTS }, () => ({ conn: 0, want: 0, call: null, told: new Set<number>() }));
  /** each serve's current project for each connection */
  on = new Map<number, number[]>();
  held: Held[] = [];
  files: File[] = Array.from({ length: PROJECTS }, () => ({
    disk: { v: 0, whole: true, by: 'start' },
    history: [{ v: 0, by: 'start' }],
    named: new Set<number>(),
    stamp: { v: 0, whole: true },
    heard: false,
    lock: false,
    waited: false,
    preview: 0,
    room: 0,
  }));
  /** who made each content that was ever settled ('start' for the first), and which of them parse */
  truth = new Map<number, string>([[0, 'start']]);
  ok = new Set<number>([0]);
  /** how often each call was committed, and where it was first sent for and where it landed */
  count = new Map<number, number>();
  sentFor = new Map<number, number>();
  landed = new Map<number, number>();
  /** whole contents an operation replaced that the history did not have */
  lost: number[] = [];

  constructor(g: Guards) {
    this.g = g;
  }

  private alive(s: number) {
    return this.serves.includes(s);
  }

  private has(f: File, v: number) {
    return f.history.some((c) => c.v === v);
  }

  /** No answer comes by a connection that is gone: what was sent is sent again. */
  private gone() {
    for (const a of this.agents) {
      if (a.conn && !this.alive(a.conn)) a.conn = 0;
      if (!a.conn && a.call?.state === 'sent') a.call.state = 'again';
    }
    this.held = this.held.filter((h) => this.alive(h.serve));
  }

  private startOne() {
    if (this.g.oneLock && this.serves.length) return;
    const s = ++this.incs;
    this.serves.push(s);
    this.on.set(
      s,
      this.agents.map(() => 0),
    );
    // it compares each file with its history, or takes the file as it is now for what it knows
    for (const f of this.files) {
      f.stamp = this.g.startLook ? null : { ...f.disk };
      // the comparison at the start is a look of its own, whatever the timer does
      if (this.g.startLook) f.heard = true;
    }
  }

  /** What was written outside is recorded, whether or not it parses: under the chat's agent if it was seen, else as outside
   * (or, unguarded, guessed). Not while it is being written; and while a git lock lies there it is put off, once.
   * Answers whether the history now has the file as it is. */
  private take(f: File, guess: number) {
    if (this.has(f, f.disk.v)) return true;
    if (this.g.settled && !f.disk.whole) return false;
    if (!this.g.keepBroken && !this.ok.has(f.disk.v)) return false;
    if (f.lock && !(this.g.lockBound && f.waited)) {
      f.waited = true;
      return false;
    }
    f.waited = false;
    const by = f.named.has(f.disk.v) ? f.disk.by : this.g.noGuess ? 'outside' : `agent${guess % AGENTS}`;
    f.history.push({ v: f.disk.v, by });
    return true;
  }

  private writeOutside(f: File, heard: boolean) {
    if (heard && this.serves.length) f.heard = true;
  }

  step([op, a]: Step) {
    const i = a % AGENTS;
    const agent = this.agents[i];
    const f = this.files[a % PROJECTS];
    this.gone();
    switch (op) {
      case 'start':
        if (this.agents.some((x) => !x.conn)) this.startOne();
        break;
      case 'race':
        this.startOne();
        this.startOne();
        break;
      case 'crash':
        if (!this.serves.length) break;
        this.serves.splice(a % this.serves.length, 1);
        for (const each of this.files) each.heard = each.waited = false;
        this.gone();
        break;
      case 'connect': {
        if (agent.conn || !this.serves.length) break;
        agent.conn = this.serves[a % this.serves.length];
        this.on.get(agent.conn)![i] = agent.want;
        if (agent.call?.state === 'sent') agent.call.state = 'again';
        break;
      }
      case 'cut':
        if (!agent.conn) break;
        agent.conn = 0;
        this.gone();
        break;
      case 'use': {
        if (!agent.conn || agent.call?.state === 'sent') break;
        agent.want = (a >> 2) % PROJECTS;
        const on = this.on.get(agent.conn)!;
        if (this.g.perSession) on[i] = agent.want;
        else on.fill(agent.want);
        break;
      }
      case 'call': {
        if (!agent.conn || agent.call) break;
        const id = ++this.ids;
        agent.call = { id, target: agent.want, state: 'sent' };
        this.sentFor.set(id, agent.want);
        this.held.push({ serve: agent.conn, agent: i, id, base: null, made: false, answered: false });
        break;
      }
      case 'again': {
        if (!agent.conn || agent.call?.state !== 'again') break;
        agent.call.state = 'sent';
        if (!this.g.carried) agent.call.target = agent.want;
        this.held.push({ serve: agent.conn, agent: i, id: agent.call.id, base: null, made: false, answered: false });
        break;
      }
      case 'read': {
        // under the project's lock: what was written outside is recorded first, and a file still written to, or one that
        // does not parse, is not read
        const h = this.held.filter((x) => !x.made && x.base === null)[a % (this.held.length || 1)];
        if (!h) break;
        if (this.g.byId && (this.count.get(h.id) ?? 0) > 0) {
          h.made = true;
          break;
        }
        const file = this.files[this.projectOf(h)];
        if (!file.disk.whole || !this.take(file, a) || !this.ok.has(file.disk.v)) break;
        h.base = file.disk.v;
        break;
      }
      case 'write': {
        const h = this.held.filter((x) => !x.made && x.base !== null)[a % (this.held.length || 1)];
        if (!h) break;
        const project = this.projectOf(h);
        const file = this.files[project];
        // read for one project and now another (a call made on the connection's project, which moved): read again
        if (this.g.compare && file.disk.v !== h.base) {
          h.base = null;
          break;
        }
        if (file.disk.whole && !this.has(file, file.disk.v)) this.lost.push(file.disk.v);
        const v = ++this.values;
        const by = `agent${h.agent}`;
        file.disk = { v, whole: true, by };
        this.truth.set(v, by);
        this.ok.add(v);
        file.history.push({ v, by, id: h.id });
        file.stamp = { v, whole: true };
        this.count.set(h.id, (this.count.get(h.id) ?? 0) + 1);
        this.landed.set(h.id, project);
        h.made = true;
        break;
      }
      case 'answer': {
        const open = this.held.filter((x) => !x.answered && (x.made || !this.g.commitFirst));
        const h = open[a % (open.length || 1)];
        if (!h) break;
        h.answered = true;
        const to = this.agents[h.agent];
        if (to.conn === h.serve && to.call?.id === h.id && to.call.state === 'sent') {
          to.told.add(h.id);
          to.call = null;
        }
        break;
      }
      case 'begin': {
        // the agent's own tool begins to write its project's file over; the system tells the serve, or does not
        const file = this.files[agent.want];
        file.disk = { v: ++this.values, whole: false, by: `agent${i}` };
        this.writeOutside(file, a % 3 !== 0);
        break;
      }
      case 'end': {
        const file = this.files[agent.want];
        if (file.disk.whole || file.disk.by !== `agent${i}`) break;
        file.disk.whole = true;
        this.truth.set(file.disk.v, file.disk.by);
        // the tool is done, or stopped half way: what it left parses or does not
        if (a % 4 !== 0) this.ok.add(file.disk.v);
        this.writeOutside(file, a % 3 !== 0);
        break;
      }
      case 'name': {
        const file = this.files[agent.want];
        // the chat's turn saw its agent's tool write the file; nobody can name what one outside wrote
        if (i === CHAT && file.disk.whole && file.disk.by === `agent${i}` && !this.has(file, file.disk.v)) file.named.add(file.disk.v);
        break;
      }
      case 'look':
        this.look(f, a);
        break;
      case 'show':
        if (this.serves.length) f.preview = this.given(f, f.preview);
        break;
      case 'send':
        if (this.serves.length) f.room = this.given(f, f.room);
        break;
      case 'lock':
        // git takes its lock, or gives it back; one never given back is one git left behind
        f.lock = !f.lock;
        if (!f.lock) f.waited = false;
        break;
    }
    this.held = this.held.filter((h) => !(h.made && h.answered));
  }

  private projectOf(h: Held) {
    return this.g.carried ? this.sentFor.get(h.id)! : this.on.get(h.serve)![h.agent];
  }

  private look(f: File, guess: number) {
    if (!this.serves.length || !(f.heard || this.g.poll)) return;
    f.heard = false;
    const changed = !f.stamp || f.stamp.v !== f.disk.v || f.stamp.whole !== f.disk.whole;
    // a taking put off for a lock is looked at again: the stamp stays as it was
    if (changed && !this.take(f, guess) && f.waited) return;
    f.stamp = { ...f.disk };
  }

  private given(f: File, was: number) {
    if (!this.g.oneSource) return f.disk.v;
    return this.has(f, f.disk.v) && (!this.g.parses || this.ok.has(f.disk.v)) ? f.disk.v : was;
  }

  /** The first rule broken now, or nothing. */
  broken(): string | undefined {
    if (this.serves.length > 1) return 'OneServe';
    for (const n of this.count.values()) if (n > 1) return 'AppliedOnce';
    for (const a of this.agents) for (const id of a.told) if (!(this.count.get(id) ?? 0) && !this.held.some((h) => h.id === id)) return 'Truthful';
    for (const [i, a] of this.agents.entries()) if (a.conn && this.alive(a.conn) && this.on.get(a.conn)![i] !== a.want) return 'OwnProject';
    for (const [id, project] of this.landed) if (project !== this.sentFor.get(id)) return 'RightProject';
    for (const f of this.files) {
      for (const v of [...f.history.map((c) => c.v), f.preview, f.room]) if (!this.truth.has(v)) return 'NeverHalf';
      if (!this.has(f, f.preview) || !this.has(f, f.room)) return 'Recorded';
      if (!this.ok.has(f.preview) || !this.ok.has(f.room)) return 'Sound';
      for (const c of f.history) {
        // a commit with no call behind it is a look's: under the chat's agent, or outside
        const guessed = c.id === undefined && c.by.startsWith('agent') && c.by !== `agent${CHAT}`;
        if (c.by !== 'outside' && (guessed || c.by !== this.truth.get(c.v))) return 'Honest';
      }
    }
    if (this.lost.length) return 'NoSilentOverwrite';
    return undefined;
  }

  /** Left alone: a serve is started if none lives, every file is looked at (twice: a git lock puts one look off), shown
   * and sent. The settled content on disk must then be recorded, and shown and sent if it parses. */
  settle(): string | undefined {
    if (!this.serves.length) this.startOne();
    for (const f of this.files) {
      this.look(f, 0);
      this.look(f, 0);
      f.preview = this.given(f, f.preview);
      f.room = this.given(f, f.room);
      const shown = f.preview === f.disk.v && f.room === f.disk.v;
      if (f.disk.whole && !(this.has(f, f.disk.v) && (shown || !this.ok.has(f.disk.v)))) return 'Caught';
    }
    return this.broken();
  }
}

/** Walks the steps: answers the first rule broken and where, or nothing. */
export function walk(g: Guards, steps: readonly Step[]): { rule: string; at: number } | null {
  const m = new Shared(g);
  for (const [at, s] of steps.entries()) {
    m.step(s);
    const rule = m.broken();
    if (rule) return { rule, at };
  }
  const rule = m.settle();
  return rule ? { rule, at: steps.length } : null;
}

/** Calls and their way through a serve come up more often, or few walks get an edit made. */
const OFTEN: Partial<Record<Op, number>> = { connect: 5, call: 5, read: 5, write: 5, answer: 5, again: 3, start: 3, look: 3, end: 3, begin: 2 };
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
