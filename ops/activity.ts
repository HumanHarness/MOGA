// How a person spends their time making films (FR10), for the start screen: the activity log beside the usage ledger
// (ops/usage.ts: time editing, which the Studio sends every few minutes, and time conversing, each turn) read back with
// the ledger's tokens as a day per square, the week against the one before, how many days in a row, and one line
// to greet the person with that says what the numbers say.
import { readActivity, readUsage } from './usage.ts';

export type Day = { date: string; edit: number; chat: number; tokens: number };
export type Week = { edit: number; chat: number; tokens: number; days: number };
/** What the greeting says, by its key in the Studio's words; `n` fills it in (days). Checked in this order:
 * first: nothing yet; away: nothing for a week or more (n days since); late: at it after 11 at night; tokens: twice
 * last week's tokens and a million or more; busy: twice last week's time and three hours or more, or five days of the
 * seven; streak: three days or more in a row (n); quiet: under half of last week's time; else the time of day. */
export type Greeting = { key: 'first' | 'away' | 'late' | 'tokens' | 'busy' | 'streak' | 'quiet' | 'morning' | 'afternoon' | 'evening'; n?: number };
export type ActivityReport = {
  /** A day per square, oldest first, starting on a Monday, ending today (local time). */
  days: Day[];
  /** The last 7 days and the 7 before them. */
  week: Week;
  lastWeek: Week;
  /** Days in a row with something done, up to today (or yesterday, while today is still empty). */
  streak: number;
  /** The project most time went into over the last 7 days. */
  topProject: string | null;
  /** The last day anything was done. */
  lastActive: string | null;
  greeting: Greeting;
};

const pad = (x: number) => String(x).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const tokensOf = (r: { input: number; output: number; cacheRead: number; cacheWrite: number }) => r.input + r.output + r.cacheRead + r.cacheWrite;
const busy = (d: Day | undefined) => !!d && (d.edit + d.chat >= 60 || d.tokens > 0);

export function greetingFor(r: Omit<ActivityReport, 'greeting'>, now: Date): Greeting {
  if (!r.lastActive) return { key: 'first' };
  const time = (w: Week) => w.edit + w.chat;
  const away = Math.round((+new Date(now.getFullYear(), now.getMonth(), now.getDate()) - +new Date(r.lastActive + 'T00:00')) / 86400e3);
  if (away >= 7) return { key: 'away', n: away };
  const h = now.getHours();
  if ((h >= 23 || h < 4) && busy(r.days.at(-1))) return { key: 'late' };
  if (r.week.tokens >= 1e6 && r.week.tokens >= 2 * r.lastWeek.tokens) return { key: 'tokens' };
  if ((time(r.week) >= 3 * 3600 && time(r.week) >= 2 * time(r.lastWeek)) || r.week.days >= 5) return { key: 'busy' };
  if (r.streak >= 3) return { key: 'streak', n: r.streak };
  if (time(r.lastWeek) >= 3600 && time(r.week) < time(r.lastWeek) / 2) return { key: 'quiet' };
  return { key: h < 12 && h >= 4 ? 'morning' : h < 18 ? 'afternoon' : 'evening' };
}

/** The last `weeks` weeks of time and tokens, a day each, with the week's sums, the streak and a greeting. */
export function activityReport(i: { weeks?: number; now?: Date } = {}): ActivityReport {
  const now = i.now ?? new Date();
  const weeks = Math.max(1, Math.min(53, i.weeks ?? 26));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // back to the Monday that makes `weeks` whole columns, this week's the last
  const start = new Date(today);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);
  const days: Day[] = [];
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) days.push({ date: dayOf(d), edit: 0, chat: 0, tokens: 0 });
  const byDate = new Map(days.map((d) => [d.date, d]));
  // the 14 days of the two weeks compared may reach before the first square
  const back = new Date(today);
  back.setDate(back.getDate() - 13);
  for (const d = new Date(back); d < start; d.setDate(d.getDate() + 1)) byDate.set(dayOf(d), { date: dayOf(d), edit: 0, chat: 0, tokens: 0 });

  let lastActive: string | null = null;
  const seen = (date: string) => (lastActive = !lastActive || date > lastActive ? date : lastActive);
  const weekAgo = dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6));
  const projects = new Map<string, number>();
  for (const r of readActivity()) {
    const date = dayOf(new Date(r.at));
    if (date > dayOf(today)) continue;
    seen(date);
    const d = byDate.get(date);
    if (d) d[r.kind] += r.seconds;
    if (r.project && date >= weekAgo) projects.set(r.project, (projects.get(r.project) ?? 0) + r.seconds);
  }
  for (const r of readUsage()) {
    const date = dayOf(new Date(r.at));
    if (date > dayOf(today)) continue;
    seen(date);
    const d = byDate.get(date);
    if (d) d.tokens += tokensOf(r);
  }
  const sum = (from: number, to: number): Week => {
    const w: Week = { edit: 0, chat: 0, tokens: 0, days: 0 };
    for (let k = from; k < to; k++) {
      const d = byDate.get(dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - k)));
      if (!d) continue;
      w.edit += d.edit;
      w.chat += d.chat;
      w.tokens += d.tokens;
      if (busy(d)) w.days++;
    }
    return w;
  };
  let streak = 0;
  for (let k = busy(byDate.get(dayOf(today))) ? 0 : 1; ; k++) {
    const date = dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - k));
    if (!busy(byDate.get(date))) break;
    streak++;
    // past the squares: count on from what was read (a streak older than the grid is rare; stop at a year)
    if (k > 366) break;
  }
  const top = [...projects].sort((a, b) => b[1] - a[1])[0];
  const r = { days, week: sum(0, 7), lastWeek: sum(7, 14), streak, topProject: top ? top[0] : null, lastActive };
  return { ...r, greeting: greetingFor(r, now) };
}
