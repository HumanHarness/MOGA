// An orchestrator's assignments (DP8): chats it starts for one part of the work each, in the mode that fits, which run
// at once and report back when their turn ends (orchestrate.ts). Chats (chat.ts) keeps the conversations; this keeps
// what an orchestrator does with them: starting, following up, listing, reading and resolving them, the claims on
// elements (claims.ts), its reports, and what the person said to an assignment directly.
import { tsxIds } from './tsx-guard.ts';
import type { Project } from '../ops/project.ts';
import * as versions from '../ops/history.ts';
import { log, logError } from '../core/log.ts';
import { migrate } from '../core/core.ts';
import type { Layer } from '../core/types.ts';
import type { Tools } from './turn.ts';
import { modeOfChat, orchestratorTools, readOrchestration, reportText, type Report } from './orchestrate.ts';
import type { Thinking } from './turn.ts';

export type AssignmentStatus = 'working' | 'idle' | 'error' | 'resolved';
/** Reports an orchestrator gets in a row with no word from the person, before they wait for one. */
const REPORTS_IN_A_ROW = 12;
const now = () => new Date().toISOString();

/** What a message pointed at, passed on as it is (chat.ts Ref and Quote). */
type Pointed = { kind: string; id?: string; composition?: string; [k: string]: unknown };
type AMessage = {
  id?: string;
  role: string;
  text: string;
  refs?: Pointed[];
  quotes?: Pointed[];
  skill?: string;
  status?: string;
  error?: string;
  from?: 'orchestrator' | 'report';
  relayed?: boolean;
  reported?: boolean;
  later?: 'pending' | 'steered' | 'queued';
  quick?: boolean;
  at?: string;
  engine?: string;
  reports?: Reported[];
  tools?: { name: string; ok?: boolean }[];
  to?: { chat: string; title: string; how: 'started' | 'sent' }[];
};
/** A chat as assignments read it (chat.ts Chat). */
type AChat = {
  id: string;
  title: string;
  engine: string;
  model?: string;
  provider?: string;
  mode?: string;
  composition?: string;
  orchestrator?: boolean;
  outside?: boolean;
  parent?: string;
  brief?: string;
  owns?: string[];
  resolved?: string;
  thinking?: Thinking;
  /** What it reported with report_to_orchestrator, in order; delivered once the orchestrator has it. */
  reports?: AReport[];
  /** An orchestrator handed out work that does not finish the person's request (no last on a handout): its reports
   * wake it, to hand out what is still missing. */
  more?: boolean;
  messages: AMessage[];
};
export type ReportState = 'progress' | 'completed' | 'blocked' | 'waiting-human' | 'failed';
const STATES: ReportState[] = ['progress', 'completed', 'blocked', 'waiting-human', 'failed'];
type AReport = { state: ReportState; summary: string; at: string; expectsReply?: boolean; turn?: string; delivered?: boolean };
/** How long finished reports wait for the others still working before the orchestrator is woken with them all, and
 * how many it takes to wake it sooner (as Tobs digests completions). */
const digestMs = () => Number(process.env.MOGA_REPORT_DIGEST_MS ?? 30_000);
const DIGEST_COUNT = 10;
/** The tool an assignment reports to its orchestrator with (the api engines; others report with their last reply). */
export const REPORT_TOOL = 'report_to_orchestrator';
const REPORT_FUNCTION = {
  name: REPORT_TOOL,
  description:
    'Report to the orchestrator that gave you this work. progress: a milestone, read on its next turn (it is not woken); completed or failed: your part is done or cannot be done, with the result; blocked or waiting-human: you cannot go on without it or the person. expects_reply: you need its answer to go on: end your turn after reporting, its answer comes as your next message. If you end your turn without a completed or failed report, your last reply is the report.',
  inputSchema: {
    type: 'object',
    required: ['state', 'summary'],
    properties: {
      state: { enum: STATES },
      summary: { type: 'string', description: 'The result, the blocker or the question, for the orchestrator.' },
      expects_reply: { type: 'boolean' },
    },
  },
};
/** A chat's turns as they ran: a message steered into a turn (held.ts) sits after its reply but was part of it. */
const turns = (c: AChat) => c.messages.filter((m) => m.later !== 'steered');
type Reported = { chat: string; title: string; status: 'done' | 'error' };
const urgent = (r: { state: ReportState; expectsReply?: boolean }) =>
  r.expectsReply || r.state === 'blocked' || r.state === 'waiting-human' || r.state === 'failed';
/** What assignments need of the conversations (Chats). */
export type AssignmentHost = {
  project: Project;
  list(): { id: string; parent?: string; orchestrator?: boolean; outside?: boolean; createdAt: string }[];
  get(id: string): AChat;
  save(c: AChat): void;
  /** A chat of its own for an assignment, on its orchestrator's engine: mode is compose or edit, none is design. */
  create(
    to: { engine: string; model?: string; provider?: string; mode?: 'compose' | 'edit'; thinking?: Thinking; orchestrator?: boolean },
    composition: string | undefined,
    title: string,
    as: { parent?: string; brief?: string; owns?: string[]; outside?: boolean },
  ): AChat;
  send(i: {
    chat: string;
    text: string;
    refs?: Pointed[];
    quotes?: Pointed[];
    skill?: string;
    background?: boolean;
    from?: 'orchestrator' | 'report';
    reports?: Reported[];
  }): Promise<unknown>;
  /** A turn is running in the chat. */
  busy(id: string): boolean;
  /** The chat's turn has not ended (an orchestrator's own turn). */
  inTurn(id: string): boolean;
};

export class Assignments {
  private host: AssignmentHost;
  constructor(host: AssignmentHost) {
    this.host = host;
  }
  /** Orchestrators whose finished reports wait for the others (digestMs). */
  private digests = new Map<string, ReturnType<typeof setTimeout>>();
  /** Whether assignments own the elements they change (claims.ts); MOGA_ASSIGN_CLAIMS=0 turns it off (the A/B). */
  claims = process.env.MOGA_ASSIGN_CLAIMS !== '0';
  private orchestratorOf(id: string): AChat {
    const o = this.host.get(id);
    if (!o.orchestrator) throw new Error(`chat ${id} is not an orchestrator`);
    return o;
  }
  private assignmentOf(orchestrator: string, chat: string): AChat {
    const c = this.host.get(chat);
    if (c.parent !== orchestrator) throw new Error(`chat ${chat} is not an assignment of this orchestrator (the open ones are listed in each message)`);
    return c;
  }
  private statusOf(c: AChat): AssignmentStatus {
    if (c.resolved) return 'resolved';
    if (this.host.busy(c.id)) return 'working';
    return turns(c).at(-1)?.status === 'error' ? 'error' : 'idle';
  }
  /** An orchestrator's assignments, most recently active first (every one not resolved, unless a status is asked). */
  assignments(orchestrator: string, f: { status?: AssignmentStatus | 'open' | 'all'; mode?: string; composition?: string; q?: string } = {}) {
    this.orchestratorOf(orchestrator);
    const q = f.q?.trim().toLowerCase();
    return this.host
      .list()
      .filter((x) => x.parent === orchestrator)
      .map((x) => this.host.get(x.id))
      .map((c) => ({ c, status: this.statusOf(c) }))
      .filter(({ status }) => (!f.status || f.status === 'open' ? status !== 'resolved' : f.status === 'all' || status === f.status))
      .filter(({ c }) => !f.mode || modeOfChat(c.mode) === f.mode)
      .filter(({ c }) => !f.composition || c.composition === f.composition)
      .filter(({ c }) => !q || [c.title, c.brief ?? '', ...c.messages.map((m) => m.text)].some((t) => t.toLowerCase().includes(q)))
      .map(({ c, status }) => {
        const last = [...c.messages].reverse().find((m) => m.role === 'agent');
        return {
          chat: c.id,
          title: c.title,
          ...(c.brief ? { brief: c.brief } : {}),
          mode: modeOfChat(c.mode),
          ...(c.composition ? { composition: c.composition } : {}),
          status,
          ...(c.owns?.length ? { owns: c.owns } : {}),
          report: (last?.error || last?.text || '').replace(/\s+/g, ' ').slice(0, 160),
        };
      });
  }
  /** What the person said to an orchestrator's assignments directly since it was last told, with each reply so far;
   * marked as told. '' when nothing. */
  relay(o: AChat): string {
    const out: string[] = [];
    // reports answered without it (all done): it reads them now, with what the person was told
    o.messages.forEach((m, k) => {
      if (m.from !== 'report' || !m.quick || m.relayed) return;
      out.push(`${m.text}\n<told-the-person>${o.messages[k + 1]?.text ?? ''}</told-the-person>`);
      m.relayed = true;
    });
    // progress reports, which do not wake it
    const progress = this.pending(o, (r) => r.state === 'progress');
    if (progress.length) out.push(reportText(progress));
    for (const x of this.host.list().filter((k) => k.parent === o.id)) {
      const c = this.host.get(x.id);
      let told = false;
      c.messages.forEach((m, k) => {
        if (m.role !== 'user' || m.from || m.relayed) return;
        const r = c.messages[k + 1];
        const answer = r?.status === 'running' ? '(still answering)' : (r?.error ? `failed: ${r.error}` : (r?.text ?? '')).replace(/\s+/g, ' ').slice(0, 300);
        out.push(
          `<person-to-assignment chat="${c.id}" title="${c.title.replace(/"/g, "'")}">\nperson: ${m.text}\nassignment: ${answer}\n</person-to-assignment>`,
        );
        m.relayed = told = true;
      });
      if (told) this.host.save(c);
    }
    return out.join('\n');
  }
  /** An orchestrator's open assignments, one line each, as its messages carry them. */
  openAssignments(orchestrator: string): string {
    const open = this.assignments(orchestrator).slice(0, 12);
    if (!open.length) return '<assignments open="0"/>';
    return `<assignments open="${open.length}">\n${open
      .map((a) => `- ${a.chat} [${a.mode}] ${a.status} "${a.title}"${a.owns ? ` owns:${a.owns.join(',')}` : ''}${a.composition ? ` on:${a.composition}` : ''}`)
      .join('\n')}\n</assignments>`;
  }
  /** Starts an assignment for an orchestrator: a chat of its own in the mode given, sent its instructions at once. */
  async createAssignment(
    orchestrator: string,
    a: { title: string; mode?: string; text?: string; forward?: boolean; brief?: string; composition?: string; owns?: string[] },
    from: 'orchestrator' | 'person' = 'orchestrator',
  ) {
    const said = this.said(this.orchestratorOf(orchestrator), a);
    const o = this.orchestratorOf(orchestrator);
    const mode = modeOfChat(a.mode);
    const owns = this.claims ? [...new Set(a.owns ?? [])] : [];
    // an element goes to one open assignment: a second claim on it is refused, naming the owner
    if (owns.length) {
      const on = a.composition || o.composition;
      // a composition in TSX by its elements' ids, one still in JSON by its elements'
      const ids = (on && tsxIds(this.host.project.dir, on)) || new Set<string>();
      const walk = (els: Layer[] = []) => els.forEach((e) => (ids.add(e.id), walk((e as { elements?: Layer[] }).elements)));
      try {
        if (on && !ids.size) walk(migrate(this.host.project.get('compositions', on)).elements as Layer[]);
      } catch {
        // a composition not made yet has nothing to own
      }
      const unknown = owns.filter((e) => !ids.has(e));
      if (unknown.length)
        throw new Error(
          `no element ${unknown.join(', ')} in ${on ?? 'the composition'}: owns takes element ids from the index (the first word of a line), not paths`,
        );
      const taken = this.assignments(orchestrator).flatMap((x) => (x.owns ?? []).filter((e) => owns.includes(e)).map((e) => `${e} (${x.title}, ${x.chat})`));
      if (taken.length) throw new Error(`already owned by an open assignment: ${taken.join(', ')}. Send the part to that one, or resolve it first`);
    }
    // the model Settings gives assignments, else the orchestrator's own
    const m = readOrchestration().assignments;
    const on =
      m?.engine || m?.model
        ? { engine: m.engine ?? o.engine, model: m.model, provider: m.provider }
        : { engine: o.engine, model: o.model, provider: o.provider };
    const thinking = m?.thinking ?? o.thinking;
    const c = this.host.create({ ...on, ...(thinking ? { thinking } : {}), ...(mode === 'design' ? {} : { mode }) }, a.composition || o.composition, a.title, {
      parent: o.id,
      ...(a.brief ? { brief: a.brief } : {}),
      ...(owns.length ? { owns } : {}),
    });
    // what it owns comes with its instructions in full (as an @-mention), so it need not read them first
    const owned = owns.filter((id) => !said.refs?.some((r) => r.kind === 'layer' && r.id === id));
    const refs = [...(said.refs ?? []), ...owned.map((id) => ({ kind: 'layer', id, ...(c.composition ? { composition: c.composition } : {}) }))];
    await this.host.send({ chat: c.id, ...said, ...(refs.length ? { refs } : {}), background: true, ...(from === 'orchestrator' ? { from } : {}) });
    return { chat: c.id, title: c.title, mode, status: 'working' as const, ...(owns.length ? { owns } : {}) };
  }
  /** The next instructions to an assignment: a resolved one is reopened, one still working reads them before its next step. */
  async sendToAssignment(
    orchestrator: string,
    chat: string,
    a: string | { text?: string; forward?: boolean },
    from: 'orchestrator' | 'person' = 'orchestrator',
  ) {
    const said = this.said(this.orchestratorOf(orchestrator), typeof a === 'string' ? { text: a, forward: false } : a);
    const c = this.assignmentOf(orchestrator, chat);
    const busy = this.host.busy(c.id);
    // one still working takes it into the turn it is on (steer): its report then answers both
    if (c.resolved) this.resolveAssignment(orchestrator, chat, true);
    await this.host.send({ chat, ...said, background: true, ...(from === 'orchestrator' ? { from } : {}) });
    return { chat, title: c.title, status: 'working' as const, ...(c.resolved ? { reopened: true } : {}), ...(busy ? { steered: true } : {}) };
  }
  /** What an assignment is sent: the person's last message to the orchestrator as they wrote it, with what they quoted,
   * mentioned and the /skill they asked for (forward, the default), and the orchestrator's text after it; without
   * forward (or with no message of the person's), the orchestrator's text alone. */
  private said(o: AChat, a: { text?: string; forward?: boolean }): { text: string; refs?: Pointed[]; quotes?: Pointed[]; skill?: string } {
    const person = a.forward === false ? undefined : [...o.messages].reverse().find((m) => m.role === 'user' && !m.from);
    const note = a.text?.trim() ?? '';
    if (!person) {
      if (!note) throw new Error("text is needed when forward is off (or there is no message of the person's to pass on)");
      return { text: note };
    }
    return {
      text: note ? `${person.text}\n\n${note}` : person.text,
      ...(person.refs?.length ? { refs: person.refs } : {}),
      ...(person.quotes?.length ? { quotes: person.quotes } : {}),
      ...(person.skill ? { skill: person.skill } : {}),
    };
  }
  /** One assignment in full: what it was asked, its last report, and the fields it changed (where, not the values). */
  readAssignment(orchestrator: string, chat: string) {
    const c = this.assignmentOf(orchestrator, chat);
    const asked = c.messages.filter((m) => m.role === 'user').map((m) => m.text);
    const last = [...c.messages].reverse().find((m) => m.role === 'agent');
    const mine = versions.commits(this.host.project).filter((x) => x.author.by?.chat === c.id && x.parent && !x.reverts && !x.undoes);
    // where it changed things, not the values: its report says what it did
    const changed = [
      ...new Set(mine.flatMap((x) => versions.diff(this.host.project, x.parent!, x.id).files.flatMap((f) => f.changes.map((ch) => `${f.path} ${ch.path}`)))),
    ];
    return {
      chat: c.id,
      title: c.title,
      ...(c.brief ? { brief: c.brief } : {}),
      mode: modeOfChat(c.mode),
      status: this.statusOf(c),
      ...(c.owns?.length ? { owns: c.owns } : {}),
      asked,
      report: last ? { text: last.text, status: last.status, ...(last.error ? { error: last.error } : {}) } : null,
      changed: changed.slice(0, 80),
    };
  }
  /** Resolves an assignment (it leaves the list and gives up what it owns), or reopens one. */
  resolveAssignment(orchestrator: string, chat: string, reopen = false) {
    const c = this.assignmentOf(orchestrator, chat);
    if (!reopen && this.host.busy(c.id)) throw new Error(`"${c.title}" is still working: stop it or wait for its report`);
    if (reopen) delete c.resolved;
    else c.resolved = now();
    this.host.save(c);
    return { chat, title: c.title, status: this.statusOf(c) };
  }
  /** The orchestrator's own tools, run here (they start and follow conversations of this process). */
  assignmentTools(o: AChat): Tools {
    const json = (v: unknown) => JSON.stringify(v);
    // the person's message the turn passes on (as said() forwards it) keeps where it went, for the person to see; `o` is
    // the turn's own copy of the conversation, which it saves
    const routed = <R extends { chat: string; title: string }>(r: R, how: 'started' | 'sent') => {
      const m = [...o.messages].reverse().find((x) => x.role === 'user' && !x.from);
      if (m && !m.to?.some((x) => x.chat === r.chat)) m.to = [...(m.to ?? []), { chat: r.chat, title: r.title, how }];
      return r;
    };
    return {
      list: async () => orchestratorTools(this.claims),
      call: async (name, input) => {
        const i = (input ?? {}) as Record<string, any>;
        // work that does not finish the request (the default): its reports come back to the orchestrator for the rest
        if (/^(create|send_to)_assignment$/.test(name)) {
          if (i.last !== true) o.more = true;
          delete i.last;
        }
        try {
          if (name === 'create_assignment') return { ok: true, text: json(routed(await this.createAssignment(o.id, i as never), 'started')) };
          if (name === 'send_to_assignment') return { ok: true, text: json(routed(await this.sendToAssignment(o.id, i.chat, i), 'sent')) };
          if (name === 'read_assignment') return { ok: true, text: json(this.readAssignment(o.id, i.chat)) };
          if (name === 'resolve_assignment') return { ok: true, text: json(this.resolveAssignment(o.id, i.chat, !!i.reopen)) };
          return { ok: false, text: `unknown tool ${name}` };
        } catch (e) {
          return { ok: false, text: (e as Error).message };
        }
      },
      close() {},
    };
  }
  /** The orchestrator of an agent outside MOGA (over MCP), which hands out work itself: the newest one, else a new one
   * on `engine`. It has no turns here; the agent waits for its reports (waitAssignments). */
  outside(engine: string): string {
    const had = this.host
      .list()
      .filter((x) => x.orchestrator && x.outside)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return had?.id ?? this.host.create({ engine, orchestrator: true }, undefined, '外部 agent 的编排', { outside: true }).id;
  }
  /** Waits until the assignments (all the open ones, or those named) have ended their turns, or `seconds` pass; their
   * reports since the last wait, and the ones still working. */
  async waitAssignments(orchestrator: string, w: { chats?: string[]; seconds?: number } = {}) {
    const ids = w.chats?.length ? w.chats : this.assignments(orchestrator).map((a) => a.chat);
    const until = Date.now() + Math.min(Math.max(w.seconds ?? 240, 1), 600) * 1000;
    while (ids.some((id) => this.host.busy(id)) && Date.now() < until) await new Promise((ok) => setTimeout(ok, 500));
    const reports: Report[] = [];
    for (const id of ids) {
      const c = this.assignmentOf(orchestrator, id);
      const m = turns(c).at(-1);
      if (this.host.busy(id) || m?.role !== 'agent' || m.reported) continue;
      m.reported = true;
      this.host.save(c);
      reports.push({ chat: c.id, title: c.title, status: m.status === 'error' ? 'error' : 'done', text: m.text, ...(m.error ? { error: m.error } : {}) });
    }
    return { reports, working: ids.filter((id) => this.host.busy(id)) };
  }
  /** An assignment's report_to_orchestrator, run in its turn: `c` is the turn's own copy of the chat, which it saves. */
  reportTools(c: AChat): Tools {
    return {
      list: async () => [REPORT_FUNCTION],
      call: async (name, input) => {
        if (name !== REPORT_TOOL) return { ok: false, text: `unknown tool ${name}` };
        const i = (input ?? {}) as Record<string, unknown>;
        const state = i.state as ReportState;
        if (!STATES.includes(state)) return { ok: false, text: `state is one of ${STATES.join(', ')}` };
        if (typeof i.summary !== 'string' || !i.summary.trim()) return { ok: false, text: 'summary says what to report' };
        const turn = turns(c).at(-1);
        (c.reports ??= []).push({
          state,
          summary: i.summary.trim(),
          at: now(),
          ...(i.expects_reply === true ? { expectsReply: true } : {}),
          ...(turn?.id ? { turn: turn.id } : {}),
        });
        this.host.save(c);
        if (c.parent) void this.report(c.parent);
        return {
          ok: true,
          text: i.expects_reply === true ? 'Reported. End your turn: the answer comes as your next message.' : 'Reported to the orchestrator.',
        };
      },
      close() {},
    };
  }
  /** The reports an orchestrator has not had yet, that `which` picks, marked as given: what its assignments reported with
   * the tool, and a turn it started that ended without a completed or failed report, as its last reply. */
  private pending(
    o: AChat,
    which: (r: { state: ReportState; expectsReply?: boolean }) => boolean,
    mark = true,
  ): (Report & { state: ReportState; expectsReply?: boolean })[] {
    const out: (Report & { state: ReportState; expectsReply?: boolean })[] = [];
    const asked = (c: AChat) => turns(c).at(-2)?.role === 'user' && turns(c).at(-2)?.from === 'orchestrator';
    for (const x of this.host.list().filter((k) => k.parent === o.id)) {
      const c = this.host.get(x.id);
      let changed = false;
      for (const r of c.reports ?? []) {
        if (r.delivered || !which(r)) continue;
        out.push({
          chat: c.id,
          title: c.title,
          state: r.state,
          status: r.state === 'failed' || r.state === 'blocked' ? 'error' : 'done',
          text: r.summary,
          ...(r.expectsReply ? { expectsReply: true } : {}),
        });
        if (mark) r.delivered = changed = true;
      }
      const m = turns(c).at(-1);
      if (asked(c) && m?.role === 'agent' && m.status !== 'running' && !m.reported) {
        const said = (c.reports ?? []).some((r) => r.turn === m.id && (r.state === 'completed' || r.state === 'failed'));
        const state: ReportState = m.status === 'error' ? 'failed' : 'completed';
        if (said) {
          if (mark) m.reported = changed = true;
        } else if (which({ state })) {
          out.push({
            chat: c.id,
            title: c.title,
            state,
            status: m.status === 'error' ? 'error' : 'done',
            text: m.text,
            ...(m.error ? { error: m.error } : {}),
          });
          if (mark) m.reported = changed = true;
        }
      }
      if (changed) this.host.save(c);
    }
    return out;
  }
  /** Wakes an orchestrator with its assignments' reports, as Tobs does: one that failed, is blocked or needs an answer at
   * once; finished ones together, once none of its assignments still works (or after digestMs, or DIGEST_COUNT of
   * them); progress waits for its next turn (relay). An orchestrator still at work has them steered into its turn.
   * Reports in a row are capped, so an orchestrator and its assignments never keep each other going. */
  async report(orchestrator: string, due = false) {
    let o: AChat;
    try {
      o = this.orchestratorOf(orchestrator);
    } catch {
      return;
    }
    // an agent outside MOGA takes its reports with waitAssignments
    if (o.outside) return;
    const waiting = this.pending(o, (r) => r.state !== 'progress', false);
    if (!waiting.length) return;
    const working = this.host
      .list()
      .filter((x) => x.parent === o.id)
      .some((x) => this.host.busy(x.id));
    if (!due && !waiting.some(urgent) && working && waiting.length < DIGEST_COUNT) {
      if (!this.digests.has(o.id))
        this.digests.set(
          o.id,
          setTimeout(() => {
            this.digests.delete(o.id);
            void this.report(o.id, true);
          }, digestMs()).unref(),
        );
      return;
    }
    clearTimeout(this.digests.get(o.id));
    this.digests.delete(o.id);
    let inRow = 0;
    for (const m of [...o.messages].reverse()) {
      if (m.role === 'user' && m.from !== 'report') break;
      if (m.from === 'report') inRow++;
    }
    if (inRow >= REPORTS_IN_A_ROW) return log('warn', 'agent.report_capped', { chat: o.id, data: { reports: waiting.length } });
    // what came in with them, progress too
    const reports = this.pending(o, () => true);
    if (!reports.length) return;
    const brief = reports.map(({ chat, title, status }) => ({ chat, title, status }));
    // the request done, nothing failed or asks: the person has the reports as they are, without an orchestrator turn;
    // it reads them with the next message
    if (!this.host.inTurn(o.id)) {
      if (!o.more && !reports.some(urgent)) {
        const said = reports.map((r) => `**${r.title}**: ${r.text.trim().split(/\n\s*\n/)[0]}`).join('\n\n');
        const at = now();
        const id = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        o.messages.push(
          { id: id(), role: 'user', at, text: reportText(reports), from: 'report', reports: brief, quick: true },
          { id: id(), role: 'agent', at, text: said, status: 'done', engine: o.engine },
        );
        return this.host.save(o);
      }
      // woken once none still works: what it hands out now (without last) wakes it again
      if (o.more && !working) {
        delete o.more;
        this.host.save(o);
      }
    }
    await this.host
      .send({ chat: o.id, text: reportText(reports), from: 'report', reports: brief, background: true })
      .catch((e: Error) => logError('agent.report', e, { chat: o.id }));
  }
}
