// Live sync's step log, this copy's side (core/log.ts, kept a week in the MOGA home's logs): where a copy's time goes
// between opening a project and being synced, so a slow join on a real network can be read afterwards (#2042: a copy
// force-quit and opened again waited 68 s, and nothing on the device said on what). One entry per step: the link's state
// as the Studio shows it, the hello and its answer, each change sent and its answer with its number, and the wait for an
// answer given up (ANSWER_MS). Entries name the room (an opaque id), numbers, revisions and the project's relative
// paths, never a token, a file's content or the Hub's address.
import { log } from '../core/log.ts';
import type { FromRoom, ToRoom } from '../core/sync-patch.ts';
import type { SyncState } from './live-link.ts';

/** How many of a change's files an entry names; the rest are counted. */
const FILES = 5;

export class SyncSteps {
  private readonly room: string;
  private shown?: SyncState;
  /** when the last hello went out, and when each change still unanswered went (ms, performance.now) */
  private hello = 0;
  private sent = new Map<number, number>();
  private you = '';
  constructor(room: string) {
    this.room = room;
  }

  private say(step: string, data: Record<string, unknown>) {
    log('info', `sync.${step}`, { data: { room: this.room, ...data } });
  }
  private since = (at: number | undefined) => (at === undefined ? undefined : Math.round(performance.now() - at));

  /** The link's state as the Studio shows it, once per change of it. */
  state(s: SyncState) {
    if (s === this.shown) return;
    this.say('state', { from: this.shown ?? null, to: s });
    this.shown = s;
  }

  /** What this copy says to the room: its hello and its changes. */
  out(m: ToRoom) {
    if (m.t === 'hello') {
      this.hello = performance.now();
      this.sent.clear();
      this.say('hello', { seq: m.seq ?? null, rev: m.rev ?? null });
    } else if (m.t === 'change') {
      this.sent.set(m.seq, performance.now());
      const files = [...new Set(m.changes.map((c) => c.file))];
      this.say('change', { seq: m.seq, files: files.slice(0, FILES), ...(files.length > FILES && { more: files.length - FILES }) });
    }
  }

  /** What the room said that answers this copy: its hello's answer, its change's, a refusal. */
  in(m: FromRoom) {
    if (m.t === 'state' || m.t === 'catchup') {
      this.you = m.you;
      const how = m.t === 'catchup' ? { applied: m.applied.length } : { ...(m.refused && { refused: true }), ...(m.forgot && { forgot: true }) };
      this.say('joined', { t: m.t, rev: m.rev, last: m.last ?? null, ...(m.fence !== undefined && { fence: m.fence }), ...how, ms: this.since(this.hello) });
    } else if (m.t === 'applied' && m.by === this.you && m.seq !== undefined && this.sent.has(m.seq)) {
      this.say('answered', { seq: m.seq, rev: m.rev, ms: this.since(this.sent.get(m.seq)) });
      this.sent.delete(m.seq);
    } else if (m.t === 'ignored' || m.t === 'fenced') {
      this.say(m.t, { seq: m.seq, ...(m.t === 'ignored' && { fence: m.fence }), ms: this.since(this.sent.get(m.seq)) });
      this.sent.delete(m.seq);
    } else if (m.t === 'error') this.say('refused', { code: m.code ?? null, ms: this.since(this.hello) });
  }

  /** The wait for the answer to change `seq` was given up: the socket goes, and hello again. */
  timeout(seq: number) {
    this.say('timeout', { seq, ms: this.since(this.sent.get(seq)) });
  }
}
