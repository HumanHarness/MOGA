// The start screen's warm corner (the `activity` operation): a line that greets the person from what they have been
// doing (away a while, busy, a lot of tokens, a streak, late at night, or just the time of day), the last 7 days'
// editing, time with the AI, tokens and the days in a row, and a square per day over the last half year, as a habit
// tracker does. Shown once there is something to show. Also what counts the editing: while a project window is open
// and the pointer moves in it, its time goes to the MOGA home every two minutes (`record_activity`); the conversation
// counts its own turns.
import { signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { cached } from '../query';
import { info, launching } from '../store';
import { here, scopes } from '../scope';
import { count } from './usage';

type Day = { date: string; edit: number; chat: number; tokens: number };
type Week = { edit: number; chat: number; tokens: number; days: number };
export type ActivityReport = {
  days: Day[];
  week: Week;
  lastWeek: Week;
  streak: number;
  topProject: string | null;
  lastActive: string | null;
  greeting: { key: 'first' | 'away' | 'late' | 'tokens' | 'busy' | 'streak' | 'quiet' | 'morning' | 'afternoon' | 'evening'; n?: number };
};

// ---------------------------------------------------------------- counting the editing

/** When the pointer last moved in each window (its scope's key). */
const moved = new Map<string, number>();
/** Seconds of editing not yet sent, by window and project. */
const pending = new Map<string, { project: string; seconds: number }>();
const TICK = 30_000;
const FLUSH_EVERY = 4;
let ticks = 0;
/** The person is at this window: called as the pointer moves over it. */
export const noteActive = () => moved.set(here().key, Date.now());
setInterval(() => {
  const now = Date.now();
  for (const s of untracked(scopes)) {
    const name = s.run(() => (untracked(launching) ? null : untracked(info)?.name));
    if (!name || now - (moved.get(s.key) ?? 0) > TICK) continue;
    const p = pending.get(s.key);
    if (p && p.project === name) p.seconds += TICK / 1000;
    else {
      if (p) void op('record_activity', p, s).catch(() => {});
      pending.set(s.key, { project: name, seconds: TICK / 1000 });
    }
  }
  if (++ticks % FLUSH_EVERY) return;
  for (const s of untracked(scopes)) {
    const p = pending.get(s.key);
    if (!p) continue;
    pending.delete(s.key);
    void op('record_activity', p, s).catch(() => {});
  }
}, TICK);

// ---------------------------------------------------------------- the start screen's card

const activity = cached<ActivityReport | null>(['activity', 26], () => op<ActivityReport>('activity', { weeks: WEEKS }).then(null, () => null));
const report = () => activity.data() ?? null;
/** Asked when the start screen shows, unless it was asked in the last minute (query.ts). */
export const loadActivity = () => activity.fresh();

const WEEKS = 26;
/** The legend's squares; the day squares grow to fill the card's width, up to MAX_CELL. */
const CELL = 12;
const MAX_CELL = 18;
const GAP = 3;
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
/** Five steps from nothing to the busiest days, in the brand's colour. */
const LEVELS = ['bg-surface-container-highest', 'bg-primary/25', 'bg-primary/50', 'bg-primary/75', 'bg-primary'];

export const duration = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? tr('home.m', { m }) : tr('home.hm', { h: Math.floor(m / 60), m: m % 60 });
};
/** A day's weight on the squares: its time, and its tokens for days before time was counted (300 a second). */
const weight = (d: Day) => d.edit + d.chat + d.tokens / 300;
const dateLabel = (date: string) => {
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}`;
};
const change = (now: number, before: number) => {
  if (!before || !now) return undefined;
  const p = Math.round(((now - before) / before) * 100);
  return tr('home.vs_last', { p: `${p >= 0 ? '+' : ''}${p}%` });
};

function Stat(props: { label: string; value: string; note?: string; testID?: string }) {
  return (
    <View class="min-w-36 flex-1 gap-(--space-1)" testID={props.testID}>
      <Text class={`${SMALL} text-muted-foreground`}>{props.label}</Text>
      <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) tabular-nums font-medium text-foreground">{props.value}</Text>
      <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{props.note ?? ' '}</Text>
    </View>
  );
}

/** A column per week (Monday on top), a square per day, its shade the day's share of the busiest; pressing one says
 * what that day held. */
function Heatmap(props: { days: Day[] }) {
  const picked = signal<string | null>(null);
  const width = signal(0);
  // as many of the latest weeks as fit at CELL or larger (a narrow card shows fewer weeks, not smaller squares)
  const shown = () => {
    const all = Math.ceil(props.days.length / 7);
    return width() ? Math.max(1, Math.min(all, Math.floor((width() + GAP) / (CELL + GAP)))) : all;
  };
  const cell = () => {
    const n = shown();
    return Math.max(CELL, Math.min(MAX_CELL, Math.floor((width() - (n - 1) * GAP) / n)));
  };
  const levelOf = () => {
    // the shades split the days that had anything into quarters, so a heavy week does not wash out the rest
    const ws = props.days
      .map(weight)
      .filter((w) => w > 0)
      .sort((a, b) => a - b);
    const q = [0.25, 0.5, 0.75].map((f) => ws[Math.floor(f * (ws.length - 1))] ?? 0);
    return (d: Day) => {
      const w = weight(d);
      return w <= 0 ? 0 : w <= q[0]! ? 1 : w <= q[1]! ? 2 : w <= q[2]! ? 3 : 4;
    };
  };
  const weeks = () => {
    const out: Day[][] = [];
    for (let k = 0; k < props.days.length; k += 7) out.push(props.days.slice(k, k + 7));
    return out.slice(-shown());
  };
  const focus = () => props.days.find((d) => d.date === picked()) ?? props.days.at(-1)!;
  const said = () => {
    const d = focus();
    return weight(d) > 0
      ? tr('home.day', { date: dateLabel(d.date), edit: duration(d.edit), chat: duration(d.chat), tokens: count(d.tokens) })
      : tr('home.day_empty', { date: dateLabel(d.date) });
  };
  return (
    <View class="gap-(--space-2)">
      <View class="flex-row" style={{ gap: GAP }} onLayout={(e) => width.set(e.bounds.size.width)} testID="home-heatmap">
        {weeks().map((w) => (
          <View style={{ gap: GAP }}>
            {w.map((d) => (
              <Press
                onPress={() => picked.set(d.date)}
                selected={focus().date === d.date}
                // the day said under the squares is drawn in ink: today, until another is pressed
                class={`rounded-(--radius-xs) ${focus().date === d.date ? 'bg-foreground' : LEVELS[levelOf()(d)]}`}
                style={{ width: cell(), height: cell() }}
                accessibilityLabel={dateLabel(d.date)}
                testID={`home-day-${d.date}`}
              />
            ))}
          </View>
        ))}
      </View>
      {/* the day, and the legend beside it, or under it when the card is narrow */}
      <View class="flex-row flex-wrap items-center justify-between gap-x-(--space-3) gap-y-(--space-1)">
        <Text class={`${SMALL} min-w-0 tabular-nums text-foreground`} testID="home-day">
          {said()}
        </Text>
        <View class="flex-row items-center" style={{ gap: GAP }}>
          <Text class={`${SMALL} mr-(--space-1) text-muted-foreground`}>{tr('home.less')}</Text>
          {LEVELS.map((l) => (
            <View class={`rounded-(--radius-xs) ${l}`} style={{ width: CELL, height: CELL }} />
          ))}
          <Text class={`${SMALL} ml-(--space-1) text-muted-foreground`}>{tr('home.more')}</Text>
        </View>
      </View>
    </View>
  );
}

/** The greeting, the week in four numbers and the squares; nothing until something was done. */
export function HomeCard() {
  return <>{report()?.lastActive ? <Card r={report()!} /> : null}</>;
}

function Card(props: { r: ActivityReport }) {
  const r = props.r;
  const g = r.greeting;
  return (
    <View class="gap-(--space-5) rounded-(--radius-xl) bg-surface-container p-(--space-5)" testID="home-card">
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground" testID={`home-greeting-${g.key}`}>
          {tr(`home.greet.${g.key}`, { n: g.n ?? 0 })}
        </Text>
        <Text class={`${SMALL} text-muted-foreground line-clamp-1`}>
          {r.topProject ? `${tr('home.last7')} · ${tr('home.top', { name: r.topProject })}` : tr('home.last7')}
        </Text>
      </View>
      <View class="flex-row flex-wrap gap-(--space-4)">
        <Stat label={tr('home.edit')} value={duration(r.week.edit)} note={change(r.week.edit, r.lastWeek.edit)} testID="home-edit" />
        <Stat label={tr('home.chat')} value={duration(r.week.chat)} note={change(r.week.chat, r.lastWeek.chat)} testID="home-chat" />
        <Stat label={tr('home.tokens')} value={count(r.week.tokens)} note={change(r.week.tokens, r.lastWeek.tokens)} testID="home-tokens" />
        <Stat label={tr('home.streak')} value={tr('home.days', { n: r.streak })} testID="home-streak" />
      </View>
      <Heatmap days={r.days} />
    </View>
  );
}
