// 批注, a view of the Agent panel (agent-pane.tsx: beside the conversation with the built-in agent, the whole panel with
// an agent outside MOGA; docs/decisions/feedback.md#feedback-bar, studio.md#agent-panel): every piece of feedback on the
// composition in front, in time order, filtered by 未解决 / 已解决 / 已失效 / 全部, by who said it, and to what is
// picked (feedback-filter.ts). A row opens it as its dot on the feedback bar does (its card over the frame); pointing at
// a row lights what it is about (feedback-lit.tsx). At its foot, its own words (feedback-composer.tsx); with an outside
// agent, a line over it says whether one waits for feedback now.
import { computed, Scroll, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped, scopedComputed } from '../scope';
import { Segmented } from '../ui/tabs';
import { Switch } from '../ui/switch';
import { Chip } from '../ui/chip';
import { ListRow } from '../ui/list';
import { IconButton } from '../ui/button';
import { LOOK } from '../ui/labels';
import { Icon, type Tone } from '../ui/icon';
import { fmt, selection, timeline } from '../store';
import { idOfPath } from '../../core/feedback-targets.ts';
import { noteFocused, picksOf } from './feedback';
import { keyPicked } from './key-picked';
import { labelOf } from './presence';
import { items, type Item } from './said';
import { openSaid } from './said-menu';
import { settleNote } from '../notes';
import { lit, litOf } from './feedback-lit';
import { FILTERS, inFilter, listed, type Filter, type Pick } from './feedback-filter';
import { KIND } from './playbar-ticks';
import { builtIn } from './agent-mode';
import { waiter, waiting } from './hand-feedback';
import { FeedbackComposer } from './feedback-composer';

const filter = scoped<Filter>('open');
const who = scoped<string | null>(null);
const aboutPicked = scoped(false);

/** The elements a piece of feedback from before names (a record with no targets). */
const namesOf = (it: Item) => {
  const x = it.note ?? it.example;
  return x?.layers?.length ? x.layers : x?.layer ? [x.layer] : [];
};
// a note kept for the batch is listed at the foot, with the composer (feedback-composer.tsx), until it is handed
const all = scopedComputed(() =>
  items({ lapsed: true })
    .filter((it) => !it.note?.held)
    .map((it) => ({ ...it, names: namesOf(it) })),
);
/** What still waits: the open feedback, on the panel's switch and its 批注 tab. */
export const openCount = () => all().filter((it) => inFilter(it, 'open')).length;

/** What is picked now: elements, keyframes, a stretch of the ruler. */
function pickNow(): Pick {
  const s = selection();
  const stretch = s?.scope === 'range' && s.to !== undefined ? { t: s.from ?? s.t ?? 0, to: s.to } : null;
  return { elements: new Set(picksOf(s).map((p) => p.layer)), keys: keyPicked(), stretch };
}

/** What a row says under its words: when, what about, its state, how many replies. */
function supporting(it: Item): string {
  const fps = timeline()?.fps ?? 30;
  const when = it.untimed ? '' : `${fmt(it.t, fps)}${it.to !== undefined && it.to > it.t ? ` – ${fmt(it.to, fps)}` : ''}`;
  const about = it.targets?.length
    ? it.targets
        .map((x) =>
          'region' in x.target ? tr('pick.circle') : idOfPath('element' in x.target ? x.target.element : 'node' in x.target ? x.target.node : x.target.keys),
        )
        .join(tr('common.list_sep'))
    : it.where;
  const state = it.resolved ? tr('feedback.state_resolved') : it.lapsed ? tr('feedback.state_lapsed') : '';
  const replies = (it.note?.thread?.length ?? 0) > 0 ? tr('feedback.replies', { n: it.note!.thread!.length }) : '';
  return [it.whoName ?? '', when, about, state, replies].filter(Boolean).join(' · ');
}

/** A row's one-press settle: resolve what is open or lapsed, open again what is resolved
 * (docs/decisions/feedback.md#resolved-hidden, #gone-and-lapsed). */
function Settle(props: { it: Item }) {
  const id = () => props.it.note?.id ?? props.it.example?.id;
  const again = () => !!props.it.resolved;
  return (
    <If when={id()}>
      <IconButton
        icon={again() ? 'rotate-ccw-clock' : 'check'}
        label={tr(again() ? 'comments.reopen' : 'comments.resolve')}
        size="sm"
        onPress={() => void settleNote(id()!, again() ? 'open' : 'resolved')}
        testID={again() ? 'feedback-reopen' : 'feedback-resolve'}
      />
    </If>
  );
}

/** A row's badge: a comment in its author's colour, a mark in its verdict's. */
function badge(it: Item): { box: string; ink: Tone } {
  if (it.kind === 'comment' && it.who) {
    const l = LOOK[labelOf(it.who)];
    return { box: l.fill, ink: l.onTone };
  }
  return { box: KIND[it.kind].box, ink: KIND[it.kind].ink };
}

export function FeedbackPane() {
  const fps = () => timeline()?.fps ?? 30;
  const count = (f: Filter) => all().filter((it) => inFilter(it, f)).length;
  const authors = computed(() => [...new Map(all().map((it) => [it.who ?? '', it.whoName ?? it.who ?? ''])).entries()].filter(([k]) => k));
  const shown = computed(() => listed(all(), { filter: filter(), who: who(), pick: aboutPicked() ? pickNow() : null, fps: fps() }));
  const focused = (it: Item) => !!noteFocused() && noteFocused() === (it.note?.id ?? it.example?.id);
  return (
    <View class="flex-1 gap-(--space-3) p-(--space-3)" testID="feedback-panel">
      <If when={!builtIn()}>
        {/* the agent this panel hands feedback to: one outside MOGA, waiting now or not */}
        <View class="flex-row items-center gap-(--space-2) px-(--space-1)" testID="agent-status">
          <Icon name="plug" size={16} tone={waiting() ? 'good' : 'muted-foreground'} />
          <Text class="min-w-0 flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {waiting() ? tr('agent_panel.mcp_waiting', { who: waiter() }) : tr('agent_panel.mcp_idle')}
          </Text>
        </View>
      </If>
      <Segmented
        value={filter()}
        items={FILTERS.map((f) => ({ value: f, label: tr(`feedback.filter_${f}`, { n: count(f) }) }))}
        onChange={(f) => filter.set(f)}
        testID="feedback-filter"
      />
      <If when={authors().length > 1}>
        <View class="flex-row flex-wrap gap-(--space-2)" testID="feedback-authors">
          <Chip size="sm" label={tr('feedback.everyone')} selected={!who()} onPress={() => who.set(null)} testID="feedback-author-all" />
          {authors().map(([k, name]) => (
            <Chip size="sm" label={name} selected={who() === k} onPress={() => who.set(who() === k ? null : k)} testID={`feedback-author-${name}`} />
          ))}
        </View>
      </If>
      <View class="flex-row items-center justify-between gap-(--space-3) px-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('feedback.about_pick')}</Text>
        <Switch checked={aboutPicked()} onChange={(on) => aboutPicked.set(on)} label={tr('feedback.about_pick')} testID="feedback-about-pick" />
      </View>
      <Scroll class="flex-1" contentClass="gap-(--space-1)" testID="feedback-list">
        {shown().map((it, i) => (
          <View onMouseEnter={() => lit.set(litOf({ t: it.t, to: it.to, targets: it.targets, names: it.names }))} onMouseLeave={() => lit.set(null)}>
            <ListRow
              index={i}
              count={shown().length}
              icon={KIND[it.kind].icon}
              badge={badge(it)}
              headline={it.text}
              supporting={supporting(it)}
              selected={focused(it)}
              dim={it.resolved || it.lapsed}
              fill="highest"
              onPress={() => openSaid(it)}
              trailing={<Settle it={it} />}
              testID={`feedback-row-${it.key}`}
              pressID={`feedback-open-${it.key}`}
            />
          </View>
        ))}
        <If when={!shown().length}>
          <Text class="p-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" testID="feedback-none">
            {tr('feedback.none')}
          </Text>
        </If>
      </Scroll>
      <FeedbackComposer />
    </View>
  );
}
