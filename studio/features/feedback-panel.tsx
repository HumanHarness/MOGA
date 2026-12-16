// 批注, the feedback side of 反馈 (feedback-hub.tsx, docs/decisions/feedback.md#feedback-panel): every piece of
// feedback on the composition in front, in time order, filtered by 未解决 / 已解决 / 已失效 / 全部, by who said it, and
// to what is picked (feedback-filter.ts). Pointing at a row lights what it is about (feedback-lit.tsx); a row opens the
// piece here, as its dot on the feedback bar does while this side shows: what it is about (a chip goes there on the
// timeline), its thread with the agent, its tags and verdicts, and a reply. At its foot, the batch: notes kept to be
// handed together (hand-feedback.tsx).
import { computed, List as ThreadList, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { scoped, scopedComputed } from '../scope';
import { Icon } from '../ui/icon';
import { Segmented } from '../ui/tabs';
import { Switch } from '../ui/switch';
import { Chip } from '../ui/chip';
import { ListRow } from '../ui/list';
import { IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { LOOK } from '../ui/labels';
import type { Tone } from '../ui/icon';
import { fmt, noteComposition, noteOn, playhead, selection, timeline } from '../store';
import { tellError } from '../error-notice';
import { IMAGE } from './draft';
import { Picture } from '../ui/surface';
import { fileUrl } from '../api';
import { idOfPath } from '../../core/feedback-targets.ts';
import { noteFocused, picksOf } from './feedback';
import { keyPicked } from './key-picked';
import { labelOf } from './presence';
import { items, type Item } from './said';
import { openSaid } from './said-menu';
import { addNote, settleNote } from '../notes';
import { lit, litOf } from './feedback-lit';
import { FILTERS, inFilter, listed, type Filter, type Pick } from './feedback-filter';
import { KIND } from './playbar-ticks';
import { TargetChips } from './said-targets';
import { NoteActions, NoteFacts, NoteFollow, ReplyRow } from './note-detail';
import { NoteField } from './note-field';
import { Batch, held, watchListeners } from './hand-feedback';

const filter = scoped<Filter>('open');
const who = scoped<string | null>(null);
const aboutPicked = scoped(false);

/** The elements a piece of feedback from before names (a record with no targets). */
const namesOf = (it: Item) => {
  const x = it.note ?? it.example;
  return x?.layers?.length ? x.layers : x?.layer ? [x.layer] : [];
};
const all = scopedComputed(() => items({ lapsed: true }).map((it) => ({ ...it, names: namesOf(it) })));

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
  const feedback = it.note ?? it.example;
  const state = it.resolved
    ? tr(feedback?.closeReason === 'not_planned' ? 'feedback.not_planned' : 'feedback.state_resolved')
    : it.lapsed
      ? tr('feedback.state_lapsed')
      : '';
  const replies = (it.note?.thread?.length ?? 0) > 0 ? tr('feedback.replies', { n: it.note!.thread!.length }) : '';
  return [state, it.whoName ?? '', when, about, ...(feedback?.tags ?? []), replies].filter(Boolean).join(' · ');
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

function List() {
  const fps = () => timeline()?.fps ?? 30;
  const count = (f: Filter) => all().filter((it) => inFilter(it, f)).length;
  const authors = computed(() => [...new Map(all().map((it) => [it.who ?? '', it.whoName ?? it.who ?? ''])).entries()].filter(([k]) => k));
  const shown = computed(() => listed(all(), { filter: filter(), who: who(), pick: aboutPicked() ? pickNow() : null, fps: fps() }));
  const focused = (it: Item) => !!noteFocused() && noteFocused() === (it.note?.id ?? it.example?.id);
  return (
    <View class="flex-1 gap-(--space-3) p-(--space-3)" testID="feedback-list-view">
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
    </View>
  );
}

/** What waits for the person here: open feedback (fixes waiting for their look among it), on 反馈's rail switch. */
export const waitingCount = () => all().filter((it) => inFilter(it, 'open')).length;

/** The piece open now, when it is on this composition. */
const focusedItem = scopedComputed(() => {
  const id = noteFocused();
  return id ? (all().find((it) => (it.note?.id ?? it.example?.id) === id) ?? null) : null;
});

/** How many messages of a long thread show at first; more come as it is scrolled to its top. */
const LATEST = 10;
/** How many of the open piece's messages show (its id with the count, so opening another starts at LATEST again). */
const loaded = scoped<{ id: string; n: number } | null>(null);
type Message = { key: string; reply?: NonNullable<NonNullable<Item['note']>['thread']>[number] };

/** One piece opened, as a thread: a line on what it is about over a list of its messages, the piece itself first and
 * every reply after it, the latest at the bottom where it opens (only the last LATEST, more as it is scrolled up). What
 * the person does with it and the field to follow up sit at the panel's foot (Foot). */
function Detail(props: { it: Item }) {
  const it = () => props.it;
  const id = () => it().note?.id ?? it().example?.id ?? it().key;
  const messages = computed<Message[]>(() => [
    { key: 'opening' },
    ...(it().note?.thread ?? []).map((reply, i) => ({ key: reply.id ?? `${i}:${reply.at}`, reply })),
  ]);
  const shown = computed(() => {
    const n = loaded()?.id === id() ? loaded()!.n : LATEST;
    return messages().slice(Math.max(0, messages().length - n));
  });
  const more = () => {
    if (shown().length < messages().length) loaded.set({ id: id(), n: shown().length + LATEST });
  };
  return (
    <View class="flex-1" testID="feedback-detail">
      <View class="flex-row items-center gap-(--space-2) px-(--space-3) py-(--space-2)">
        <IconButton icon="arrow-left" label={tr('hub.back')} size="sm" onPress={() => noteFocused.set(null)} testID="feedback-back" />
        <Text
          class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
          testID="feedback-detail-about"
        >
          {supporting(it())}
        </Text>
      </View>
      {/* one cell per message, made as it nears the screen; a new note on another piece starts the list anew */}
      <Each of={[id()]} key={(k) => k}>
        {() => (
          <ThreadList
            each={shown()}
            keyExtractor={(m: Message) => m.key}
            initialScrollAtEnd
            maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 48 }}
            onLoadMoreAtStart={more}
            estimatedItemSize={72}
            class="flex-1"
            contentClass="gap-(--space-4) px-(--space-3) pb-(--space-3)"
            testID="feedback-thread"
          >
            {(m: () => Message) => (m().reply ? <ReplyRow r={m().reply!} /> : <Opening it={it()} />)}
          </ThreadList>
        )}
      </Each>
    </View>
  );
}

/** The piece that opened the thread, as its first message: who said it, its words and pictures, what it is about (a
 * chip goes there on the timeline), its tags. */
function Opening(props: { it: Item }) {
  const it = () => props.it;
  return (
    <View class="gap-(--space-2)" testID="feedback-opening">
      <View class="flex-row items-center gap-(--space-2)">
        <View class={`h-6 w-6 items-center justify-center rounded-(--radius-full) ${badge(it()).box}`}>
          <Icon name={KIND[it().kind].icon} size={14} tone={badge(it()).ink} />
        </View>
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{it().whoName ?? ''}</Text>
      </View>
      <Text class="text-(length:--type-body-large) leading-(--type-body-large-line) text-foreground" testID="feedback-detail-text">
        {it().text}
      </Text>
      <Pictures it={it()} />
      <If when={it().targets?.length}>
        <TargetChips id={it().note?.id} targets={it().targets!} t={it().t} to={it().to} />
      </If>
      <NoteFacts />
    </View>
  );
}

/** The reference pictures a note came with (pasted or picked into its words, media:<path>), as the agent will see
 * them: what the note asks to look like. */
function Pictures(props: { it: Item }) {
  const paths = computed(() => (props.it.note?.mentions ?? []).filter((k) => k.startsWith('media:') && IMAGE.test(k)).map((k) => k.slice(6)));
  return (
    <If when={paths().length}>
      <Scroll horizontal contentClass="flex-row gap-(--space-2)" testID="feedback-detail-pictures">
        <Each of={paths()} key={(p) => p}>
          {(p) => (
            <View class="w-32 overflow-hidden rounded-(--radius) bg-surface-container-high" style={{ aspectRatio: 16 / 9 }} tooltip={p()}>
              <Picture src={fileUrl(p())} class="absolute inset-0 h-full w-full object-cover" testID="feedback-detail-picture" />
            </View>
          )}
        </Each>
      </Scroll>
    </If>
  );
}

/** Writes a note straight from the panel, with nothing picked: about what the tab shows at the playhead, naming what
 * it is about by @, a skill by / and a look by a picture (note-field.tsx). It waits in the batch as the toolbar's notes
 * do. */
function Say() {
  return (
    <NoteField
      placeholder={tr('hub.say_placeholder')}
      hint={tr('hub.say_hint')}
      sendLabel={tr('toolbar.send_note_button')}
      ready={() => !!(noteComposition() || noteOn())}
      onSend={async (text, mentions) => {
        try {
          await addNote({ t: playhead() }, text, { mentions, quote: false, held: true });
          return true;
        } catch (e) {
          tellError(tr('hub.say_failed'), e);
          return false;
        }
      }}
      testID="feedback-say"
    />
  );
}

/** The batch at the foot: closed to one line saying how many are kept, open to the batch itself. Closed while a piece
 * is open, so its thread has the room. Its mark, words and chevron share one centre line, however many lines it has. */
function Foot() {
  const open = signal(false);
  watchListeners();
  return (
    <View class="gap-(--space-2) bg-surface-container-low px-(--space-3) py-(--space-2)" testID="feedback-foot">
      {/* the field stays at the foot: a new note on the list; on the piece open, what to do with it and a follow-up
          (none once it is settled, until it is opened again) */}
      <If when={focusedItem()} else={<Say />}>
        <NoteActions />
        <NoteFollow />
      </If>
      <Press
        ref={spot('feedback-batch', () => () => open.set(!untracked(open)))}
        onPress={() => open.set(!open())}
        accessibilityLabel={held() ? tr('feedback.hand', { n: held() }) : tr('feedback.batch')}
        class="flex-row items-center gap-(--space-4) rounded-(--radius) bg-surface-container-high py-(--space-2) pl-(--space-4) pr-(--space-3) hover:bg-accent"
        testID="feedback-batch"
      >
        <View class="h-8 w-8 items-center justify-center rounded-(--radius-full) bg-secondary-container">
          <Icon name="list" size={16} tone="on-secondary-container" />
        </View>
        <View class="min-w-0 flex-1">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
            {held() ? tr('feedback.hand', { n: held() }) : tr('feedback.batch')}
          </Text>
          <If when={held()}>
            <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('hub.batch_hint')}</Text>
          </If>
        </View>
        <Icon name={open() ? 'chevron-down' : 'chevron-up'} size={18} tone="muted-foreground" />
      </Press>
      <If when={open() && !focusedItem()}>
        <Batch done={() => open.set(false)} class="gap-(--space-2)" style={{ maxHeight: 360 }} testID="feedback-batch-list" />
      </If>
    </View>
  );
}

export function FeedbackPane() {
  return (
    <View class="flex-1" testID="feedback-panel">
      <If when={focusedItem()} else={<List />}>
        <Detail it={focusedItem()!} />
      </If>
      <Foot />
    </View>
  );
}
