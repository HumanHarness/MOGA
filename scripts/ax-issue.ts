// Reads and writes who holds an issue, as docs/ax/issue-workflow.md defines it: the thread named in the first
// `Claimed by thread:` comment after the last release or reopen holds it, until it releases, or goes quiet and another
// thread takes it over by naming it.
// Only `gh api` (REST), so it runs wherever gh is signed in.
//   node scripts/ax-issue.ts status <n>
//   node scripts/ax-issue.ts claim <n> --thread "<title>" [--session <url>]
//   … list, update, block, unblock, release, takeover, close: see usage below.
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const HOUR = 3_600_000;
export const STALE_CLAIMED_MS = 72 * HOUR;
export const STALE_WAITING_MS = 14 * 24 * HOUR;
export const NEXT_RESERVED_MS = 24 * HOUR;
const STATUS = ['status:claimed', 'status:blocked', 'status:in-review'] as const;

export type Event =
  | { kind: 'comment'; at: string; body: string }
  | { kind: 'reopened' | 'closed'; at: string }
  | { kind: 'pr'; at: string; number: number; state: string; title: string };

export interface Claim {
  holder: string | null;
  since: string | null;
  lastActivity: string | null;
  /** a release named the next thread: only it may claim until `until` */
  reserved: { thread: string; until: string } | null;
  /** claims and takeovers that lost to the holder's and are void */
  void: string[];
}

const first = (body: string) => body.replace(/\r/g, '').split('\n')[0].trim();
const by = (line: string, verb: string) => {
  const m = new RegExp(`^${verb} by thread:\\s*(.+)$`, 'i').exec(line);
  return m ? m[1].trim() : null;
};
const field = (body: string, name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'im').exec(body.replace(/\r/g, ''))?.[1].trim() ?? null;

/** Who holds the issue after these events, in order. Pure, so the rules are tested without GitHub. */
export function readClaim(events: Event[]): Claim {
  let c: Claim = {
    holder: null,
    since: null,
    lastActivity: null,
    reserved: null,
    void: [],
  };
  for (const e of events) {
    if (e.kind !== 'comment' && e.kind !== 'pr') {
      c = {
        holder: null,
        since: null,
        lastActivity: null,
        reserved: null,
        void: [],
      };
      continue;
    }
    if (e.kind === 'pr') {
      if (c.holder) c.lastActivity = e.at;
      continue;
    }
    const line = first(e.body);
    const claimed = by(line, 'Claimed');
    const taken = by(line, 'Taken over');
    const released = by(line, 'Released');
    if (taken) {
      // A takeover replaces the holder it names, not whoever holds the issue by now: of two threads that both found the
      // same stale claim, the first one's takeover changes the holder, so the second one's names the wrong thread.
      const from = field(e.body, 'From');
      if (c.holder && same(c.holder, taken)) {
        c.lastActivity = e.at;
        continue;
      }
      if (!c.holder || !from || !same(from, c.holder)) {
        c.void.push(taken);
        continue;
      }
      c = {
        holder: taken,
        since: e.at,
        lastActivity: e.at,
        reserved: null,
        void: [],
      };
    } else if (claimed) {
      const reservedForOther = c.reserved && Date.parse(e.at) < Date.parse(c.reserved.until) && !same(c.reserved.thread, claimed);
      if (!c.holder && !reservedForOther)
        c = {
          holder: claimed,
          since: e.at,
          lastActivity: e.at,
          reserved: null,
          void: [],
        };
      else if (c.holder && same(c.holder, claimed)) c.lastActivity = e.at;
      else c.void.push(claimed);
    } else if (released && c.holder && same(c.holder, released)) {
      const next = field(e.body, 'Next');
      c = {
        holder: null,
        since: null,
        lastActivity: null,
        reserved: next
          ? {
              thread: next,
              until: new Date(Date.parse(e.at) + NEXT_RESERVED_MS).toISOString(),
            }
          : null,
        void: c.void,
      };
    } else if (c.holder) {
      const who = /^[\w ]+ (?:by|from) thread:\s*(.+)$/i.exec(line)?.[1].trim();
      if (who && same(who, c.holder)) c.lastActivity = e.at;
    }
  }
  return c;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function isStale(c: Claim, labels: string[], now = Date.now()): boolean {
  if (!c.holder || !c.lastActivity) return false;
  const waiting = labels.includes('status:blocked') || labels.includes('status:in-review');
  return now - Date.parse(c.lastActivity) > (waiting ? STALE_WAITING_MS : STALE_CLAIMED_MS);
}

// ---- GitHub ----

let REPO = 'HumanHarness/MOGA';

function gh(args: string[], input?: unknown): unknown {
  const out = execFileSync('gh', ['api', ...args, ...(input === undefined ? [] : ['--input', '-'])], {
    input: input === undefined ? undefined : JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  return out.trim() ? JSON.parse(out) : null;
}

interface Issue {
  number: number;
  title: string;
  state: string;
  state_reason: string | null;
  labels: { name: string }[];
  assignees: { login: string }[];
  pull_request?: unknown;
}

function issue(n: number): Issue {
  return gh([`repos/${REPO}/issues/${n}`]) as Issue;
}

function timeline(n: number): Event[] {
  const events: Event[] = [];
  for (let page = 1; ; page++) {
    const batch = gh([`repos/${REPO}/issues/${n}/timeline?per_page=100&page=${page}`]) as Record<string, any>[];
    for (const t of batch) {
      if (t.event === 'commented') events.push({ kind: 'comment', at: t.created_at, body: t.body ?? '' });
      else if (t.event === 'reopened' || t.event === 'closed') events.push({ kind: t.event, at: t.created_at });
      else if (t.event === 'cross-referenced' && t.source?.issue?.pull_request) {
        const pr = t.source.issue;
        events.push({
          kind: 'pr',
          at: pr.updated_at,
          number: pr.number,
          state: pr.state,
          title: pr.title,
        });
      }
    }
    if (batch.length < 100) break;
  }
  // a PR's updated_at may be later than the comments after its cross-reference
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const FOOTER = process.env.CLAUDECODE ? '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_' : '';

function comment(n: number, lines: (string | null | false | undefined)[]) {
  const body = lines.filter((l): l is string => typeof l === 'string').join('\n') + FOOTER;
  gh(['-X', 'POST', `repos/${REPO}/issues/${n}/comments`], { body });
}

function setStatus(n: number, have: string[], want: (typeof STATUS)[number] | null) {
  for (const l of have) {
    if (l.startsWith('status:') && l !== want) gh(['-X', 'DELETE', `repos/${REPO}/issues/${n}/labels/${encodeURIComponent(l)}`]);
  }
  if (want && !have.includes(want)) gh(['-X', 'POST', `repos/${REPO}/issues/${n}/labels`], { labels: [want] });
}

function state(n: number) {
  const i = issue(n);
  if (i.pull_request) fail(`#${n} is a pull request, not an issue`);
  const events = timeline(n);
  const labels = i.labels.map((l) => l.name);
  const claim = readClaim(events);
  const prs = new Map<number, Extract<Event, { kind: 'pr' }>>();
  for (const e of events) if (e.kind === 'pr') prs.set(e.number, e);
  return {
    issue: i,
    labels,
    claim,
    stale: isStale(claim, labels),
    prs: [...prs.values()],
  };
}

/** Posts a claim or a takeover, then reads the issue again: only the comment that landed first makes its thread the holder. */
function hold(n: number, thread: string, what: 'claim' | 'takeover', lines: (string | false | undefined)[]): Issue {
  comment(n, lines);
  const after = state(n);
  const { holder } = after.claim;
  if (!holder || !same(holder, thread)) {
    const now = holder ? `held by thread "${holder}"` : 'no longer held by anyone';
    comment(n, [`Released by thread: ${thread}`, `Why: lost the ${what} race; the issue is ${now}`]);
    fail(`lost the race: #${n} is ${now}; ${holder ? 'pick other work' : 'run `status`, then `claim`'}`);
  }
  setStatus(n, after.labels, 'status:claimed');
  return after.issue;
}

function fail(message: string, code = 1): never {
  console.error(message);
  process.exit(code);
}

// ---- commands ----

const USAGE = `usage: node scripts/ax-issue.ts <command> [--repo owner/name]
  status <n>
  list [--label L]
  claim <n> --thread T [--session URL]
  update <n> --thread T --note "…"
  block <n> --thread T --on "#123" [--on "person: …"]
  unblock <n> --thread T [--note "…"]
  release <n> --thread T --why "…" --left "…" [--next T2]
  takeover <n> --thread T
  close <n> --as duplicate --of M [--thread T] [--note "…"]
  close <n> --as wontfix --why "…" [--thread T]
See docs/ax/issue-workflow.md.`;

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      repo: { type: 'string' },
      thread: { type: 'string' },
      session: { type: 'string' },
      note: { type: 'string' },
      on: { type: 'string', multiple: true },
      why: { type: 'string' },
      left: { type: 'string' },
      next: { type: 'string' },
      as: { type: 'string' },
      of: { type: 'string' },
      label: { type: 'string' },
    },
  });
  if (values.repo) REPO = values.repo;
  const [cmd, num] = positionals;
  const n = Number(num);
  const thread = values.thread?.trim();
  const needN = () => (Number.isInteger(n) && n > 0 ? n : fail(USAGE, 2));
  const needThread = () => thread || fail(`${cmd} needs --thread "<the thread's title>"`, 2);
  const mine = (s: ReturnType<typeof state>) => {
    if (!s.claim.holder || !same(s.claim.holder, needThread())) fail(`#${n} is not held by thread "${thread}" (holder: ${s.claim.holder ?? 'none'})`);
  };

  switch (cmd) {
    case 'status': {
      const s = state(needN());
      const st =
        s.issue.state === 'closed'
          ? `closed:${s.issue.state_reason ?? 'completed'}`
          : (s.labels.find((l) => l.startsWith('status:'))?.slice(7) ?? (s.claim.holder ? 'claimed (unlabelled)' : 'unclaimed'));
      console.log(
        JSON.stringify(
          {
            number: n,
            title: s.issue.title,
            state: st,
            ...s.claim,
            stale: s.stale,
            assignees: s.issue.assignees.map((a) => a.login),
            prs: s.prs.map((p) => ({
              number: p.number,
              state: p.state,
              title: p.title,
            })),
          },
          null,
          2,
        ),
      );
      return;
    }
    case 'list': {
      const q = `repos/${REPO}/issues?state=open&per_page=100${values.label ? `&labels=${encodeURIComponent(values.label)}` : ''}`;
      for (let page = 1; ; page++) {
        const batch = gh([`${q}&page=${page}`]) as Issue[];
        for (const i of batch) {
          if (i.pull_request) continue;
          const st =
            i.labels
              .map((l) => l.name)
              .find((l) => l.startsWith('status:'))
              ?.slice(7) ?? (i.assignees.length ? `person:${i.assignees[0].login}` : 'free?');
          console.log(`#${i.number}\t${st}\t${i.title}`);
        }
        if (batch.length < 100) break;
      }
      console.error('free? = no status label; run `status <n>` before claiming: an older claim may lack its label.');
      return;
    }
    case 'claim': {
      const s = state(needN());
      if (s.issue.state !== 'open') fail(`#${n} is closed (${s.issue.state_reason}); reopen it with a reason first`);
      if (s.claim.holder) {
        if (same(s.claim.holder, needThread())) return void console.log(`#${n} is already yours`);
        fail(`#${n} is held by thread "${s.claim.holder}" since ${s.claim.since}${s.stale ? ' (stale: see `takeover`)' : ''}`);
      }
      if (s.claim.reserved && Date.now() < Date.parse(s.claim.reserved.until) && !same(s.claim.reserved.thread, needThread()))
        fail(`#${n} was handed to thread "${s.claim.reserved.thread}" until ${s.claim.reserved.until}`);
      const held = hold(n, thread!, 'claim', [`Claimed by thread: ${thread}`, values.session && `Session: ${values.session}`]);
      console.log(`claimed #${n}: ${held.title}`);
      return;
    }
    case 'update': {
      const s = state(needN());
      mine(s);
      comment(n, [`Update from thread: ${thread}`, values.note ?? fail('update needs --note', 2)]);
      return;
    }
    case 'block': {
      const s = state(needN());
      mine(s);
      const on = values.on?.length ? values.on : fail('block needs --on "<#n | PR #n | person: … | device: … | service: …>"', 2);
      comment(n, [`Blocked by thread: ${thread}`, ...on.map((o) => `Waiting on: ${o}`), values.note]);
      setStatus(n, s.labels, 'status:blocked');
      return;
    }
    case 'unblock': {
      const s = state(needN());
      mine(s);
      comment(n, [`Unblocked by thread: ${thread}`, values.note]);
      setStatus(n, s.labels, s.prs.some((p) => p.state === 'open') && s.labels.includes('status:in-review') ? 'status:in-review' : 'status:claimed');
      return;
    }
    case 'release': {
      const s = state(needN());
      mine(s);
      if (!values.why || !values.left) fail('release needs --why and --left (the handoff note)', 2);
      comment(n, [`Released by thread: ${thread}`, `Why: ${values.why}`, `Left: ${values.left}`, values.next && `Next: ${values.next}`]);
      setStatus(n, s.labels, null);
      return;
    }
    case 'takeover': {
      const s = state(needN());
      if (s.issue.state !== 'open') fail(`#${n} is closed`);
      if (!s.claim.holder) fail(`#${n} is not claimed: use claim`);
      if (!s.stale) fail(`#${n}'s claim by "${s.claim.holder}" is live (last activity ${s.claim.lastActivity})`);
      const held = hold(n, needThread(), 'takeover', [`Taken over by thread: ${thread}`, `From: ${s.claim.holder}`, `Quiet since: ${s.claim.lastActivity}`]);
      console.log(`took over #${n}: ${held.title}`);
      return;
    }
    case 'close': {
      const s = state(needN());
      if (s.issue.state !== 'open') fail(`#${n} is already closed`);
      if (s.claim.holder && thread && !same(s.claim.holder, thread) && !s.stale)
        fail(`#${n} is held by thread "${s.claim.holder}"; ask it, or the person, to close it`);
      let reason: 'duplicate' | 'not_planned';
      if (values.as === 'duplicate') {
        const of = Number(values.of?.replace('#', ''));
        if (!of) fail('close --as duplicate needs --of <issue>', 2);
        comment(n, [`Duplicate of #${of}`, values.note, thread && `(closed by thread: ${thread})`]);
        gh(['-X', 'POST', `repos/${REPO}/issues/${n}/labels`], {
          labels: ['duplicate'],
        });
        reason = 'duplicate';
      } else if (values.as === 'wontfix') {
        if (!values.why) fail('close --as wontfix needs --why', 2);
        comment(n, [`Won't do: ${values.why}`, values.note, thread && `(closed by thread: ${thread})`]);
        gh(['-X', 'POST', `repos/${REPO}/issues/${n}/labels`], {
          labels: ['wontfix'],
        });
        reason = 'not_planned';
      } else return fail('close needs --as duplicate or --as wontfix (a completed issue is closed by its PR)', 2);
      setStatus(
        n,
        s.labels.filter((l) => l.startsWith('status:')),
        null,
      );
      try {
        gh(['-X', 'PATCH', `repos/${REPO}/issues/${n}`], {
          state: 'closed',
          state_reason: reason,
        });
      } catch {
        // a GitHub without the duplicate reason: not planned, and the label and comment say which
        gh(['-X', 'PATCH', `repos/${REPO}/issues/${n}`], {
          state: 'closed',
          state_reason: 'not_planned',
        });
      }
      return;
    }
    default:
      fail(USAGE, 2);
  }
}

if (import.meta.main) main();
