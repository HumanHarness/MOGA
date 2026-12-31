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
import { Button, IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { LOOK } from '../ui/labels';
import type { Tone } from '../ui/icon';
import { fmt, noteComposition, noteOn, playhead, selection } from '../store';
import { agentMode } from './agent-mode';
import { frameRate } from './frame-rate';
import { startGuide } from './guide';
import { tellError } from '../error-notice';
import { idOfPath } from '../../core/feedback-targets.ts';
import { noteFocused, picksOf } from './feedback';
import { keyPicked } from './key-picked';
import { labelOf } from './presence';
import { items, type Item } from './said';
import { openSaid, peekSaid } from './said-menu';
import { addNote } from '../notes';
import { lit, litOf } from './feedback-lit';
import { FILTERS, inFilter, listed, type Filter, type Pick } from './feedback-filter';
import { KIND } from './playbar-ticks';
import { TargetChips } from './said-targets';
import { noteExpanded, NoteActions, NoteFacts, NoteFollow, ReplyRow, Settle } from './note-detail';
import { peopleOf, StackedAvatars } from './people';
import { NoteField } from './note-field';
import { ThreadMessage } from './thread-message';
import { Batch, editKept, held, watchListeners } from './hand-feedback';
import type { Note } from '../api';

const filter = scoped<Filter>('open');
const who = scoped<string | null>(null);
const aboutPicked = scoped(false);

/** The elements a piece of feedback from before names (a record with no targets). */
const namesOf = (it: Item) => {
  const x = it.note ?? it.example;
  return x?.layers?.length ? x.layers : x?.layer ? [x.layer] : [];
};
const all = scopedComputed(() => items({ lapsed: true }).map((it) => ({ ...it, names: namesOf(it) })));
type Listed = ReturnType<typeof all>[number];

/** What is picked now: elements, keyframes, a stretch of the ruler. */
function pickNow(): Pick {
  const s = selection();
  const stretch = s?.scope === 'range' && s.to !== undefined ? { t: s.from ?? s.t ?? 0, to: s.to } : null;
  return { elements: new Set(picksOf(s).map((p) => p.layer)), keys: keyPicked(), stretch };
}

/** What a row says under its words: when, what about, its state; in the thread's head also its tags and how many
 * replies (a row shows those in its foot, as chips and the people in it). */
function supporting(it: Item, all = true): string {
  const fps = frameRate();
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
  return (all ? [state, it.whoName ?? '', when, about, ...(feedback?.tags ?? []), replies] : [state, when, about]).filter(Boolean).join(' · ');
}

/** A row's settle, the same split button as its thread's (note-detail.tsx Settle): resolve or put aside what is open
 * or lapsed, open again what is resolved (docs/decisions/feedback.md#resolved-hidden, #gone-and-lapsed). */
function RowSettle(props: { it: Item }) {
  const id = () => props.it.note?.id ?? props.it.example?.id;
  return (
    <If when={id()}>
      <Settle id={id()!} open={!props.it.resolved} ids={{ resolve: 'feedback-resolve', notPlanned: 'feedback-not-planned', reopen: 'feedback-reopen' }} />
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
  const fps = () => frameRate();
  const count = (f: Filter) => all().filter((it) => inFilter(it, f)).length;
  const authors = computed(() => [...new Map(all().map((it) => [it.who ?? '', it.whoName ?? it.who ?? ''])).entries()].filter(([k]) => k));
  const shown = computed(() => listed(all(), { filter: filter(), who: who(), pick: aboutPicked() ? pickNow() : null, fps: fps() }));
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
          <Row it={it} index={i} count={shown().length} next={shown()[i + 1]} />
        ))}
        <If when={!shown().length}>
          <Text class="p-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" testID="feedback-none">
            {tr('feedback.none')}
          </Text>
        </If>
        {/* with an agent outside MOGA the conversation, whose empty page offers the tutorial (starters.tsx), is not here */}
        <If when={!items().length && agentMode() === 'mcp'}>
          <View class="flex-row px-(--space-1)">
            <Button
              label={tr('starter.tutorial')}
              icon="mouse-pointer-click"
              variant="text"
              size="sm"
              onPress={() => startGuide()}
              testID="feedback-tutorial"
            />
          </View>
        </If>
      </Scroll>
    </View>
  );
}

/** How many of a piece's latest replies its row shows unfolded. */
const INLINE = 3;
const idOf = (it: Item) => it.note?.id ?? it.example?.id ?? it.key;
/** Who opened a piece: its note's author, or the person (a mark). */
const openerOf = (it: Item): 'person' | 'agent' => it.note?.by?.kind ?? (it.note?.author === 'agent' ? 'agent' : 'person');

/** A piece in the list, folded: its words, when and what about, settled in one press; its tags and the people in its
 * thread at its foot. Pressed, it unfolds in place (one at a time) to its latest replies and a field to answer, so most
 * feedback is answered without leaving the list; its whole thread opens as a page of its own. */
function Row(props: { it: Listed; index: number; count: number; next?: Item }) {
  const it = () => props.it;
  const open = () => noteExpanded() === idOf(it());
  const people = () => peopleOf([{ side: openerOf(it()), by: it().note?.by }, ...(it().note?.thread ?? []).map((r) => ({ side: r.author, by: r.by }))]);
  const tags = () => (it().note ?? it().example)?.tags ?? [];
  const toggle = () => {
    if (open()) return noteExpanded.set(null);
    noteExpanded.set(idOf(it()));
    peekSaid(it());
  };
  return (
    <View onMouseEnter={() => lit.set(litOf({ t: it().t, to: it().to, targets: it().targets, names: it().names }))} onMouseLeave={() => lit.set(null)}>
      <ListRow
        index={props.index}
        count={props.count}
        icon={KIND[it().kind].icon}
        badge={badge(it())}
        headline={it().text}
        supporting={supporting(it(), false)}
        selected={open()}
        dim={it().resolved || it().lapsed}
        fill="highest"
        onPress={toggle}
        trailing={<RowSettle it={it()} />}
        chips={
          <View class="gap-(--space-3)">
            <View class="flex-row items-center gap-(--space-2)">
              <View class="min-w-0 flex-1 flex-row flex-wrap gap-(--space-1)">
                {tags().map((tag) => (
                  <Chip size="inline" label={tag} />
                ))}
              </View>
              <StackedAvatars people={people()} testID={`feedback-people-${it().key}`} />
            </View>
            <If when={open()}>
              <Unfolded it={it()} next={props.next} />
            </If>
          </View>
        }
        testID={`feedback-row-${it().key}`}
        pressID={`feedback-expand-${it().key}`}
      />
    </View>
  );
}

/** A row unfolded: its latest replies, its whole thread a press away, the person's verdict on a fix and a field to
 * follow up (none once settled), and the next piece. */
function Unfolded(props: { it: Item; next?: Item }) {
  const n = () => props.it.note ?? null;
  const thread = () => n()?.thread ?? [];
  return (
    <View class="gap-(--space-3)" testID="feedback-unfolded">
      <Each of={thread().slice(-INLINE)} key={(r) => r.id ?? r.at}>
        {(r) => <ReplyRow r={r()} note={n()} />}
      </Each>
      <View class="flex-row items-center justify-between">
        <Button
          label={thread().length > INLINE ? tr('feedback.thread_all', { n: thread().length + 1 }) : tr('feedback.thread_open')}
          icon="message-square"
          variant="text"
          size="sm"
          onPress={() => openSaid(props.it)}
          testID="feedback-open-thread"
        />
        <If when={props.next}>
          <IconButton
            icon="chevron-down"
            label={tr('feedback.next')}
            size="sm"
            onPress={() => {
              noteExpanded.set(idOf(props.next!));
              peekSaid(props.next!);
            }}
            testID="feedback-next"
          />
        </If>
      </View>
      <NoteActions note={n()} settle={false} />
      <NoteFollow note={n()} />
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
            {(m: () => Message) => (m().reply ? <ReplyRow r={m().reply!} note={it().note} /> : <Opening it={it()} />)}
          </ThreadList>
        )}
      </Each>
    </View>
  );
}

/** The piece that opened the thread, as its first message: who said it, its words, what they point at and the
 * pictures they brought, what it is about (a chip goes there on the timeline), its tags. */
function Opening(props: { it: Item }) {
  const it = () => props.it;
  const n = () => it().note;
  const side = () => (n()?.by?.kind ?? (n()?.author === 'agent' ? 'agent' : 'person')) as 'person' | 'agent';
  return (
    <ThreadMessage side={side()} by={n()?.by} text={it().text} mentions={n()?.mentions} note={n()} testID="feedback-opening">
      <If when={it().targets?.length}>
        <TargetChips id={n()?.id} targets={it().targets!} t={it().t} to={it().to} />
      </If>
      <NoteFacts note={n() ?? null} />
    </ThreadMessage>
  );
}

/** Writes a note straight from the panel, with nothing picked: about what the tab shows at the playhead, naming what
 * it is about by @, a skill by / and a look by a picture (note-field.tsx). It waits in the batch as the toolbar's notes
 * do. A kept note brought back from the batch (`editing`) is reworded in place instead (edit_held_note): no agent has
 * seen it yet. */
function Say(props: { editing: () => Note | null; stop: () => void; control: (c: { put: (text: string) => void; clear: () => void }) => void }) {
  return (
    <NoteField
      placeholder={tr('hub.say_placeholder')}
      hint={tr('hub.say_hint')}
      sendLabel={props.editing() ? tr('hub.edit_save') : tr('toolbar.send_note_button')}
      sendIcon={props.editing() ? 'check' : 'send'}
      editing={props.editing() ? { label: tr('hub.editing'), cancel: tr('hub.edit_cancel'), onCancel: props.stop } : null}
      control={props.control}
      ready={() => !!(noteComposition() || noteOn())}
      onSend={async (text, mentions) => {
        const was = props.editing();
        try {
          if (was) {
            // its @names come back as plain words, so what it named before stays with what is named now
            await editKept(was.id, text, [...new Set([...(was.mentions ?? []), ...mentions])]);
            props.stop();
          } else await addNote({ t: playhead() }, text, { mentions, quote: false, held: true });
          return true;
        } catch (e) {
          tellError(tr(was ? 'hub.edit_failed' : 'hub.say_failed'), e);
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
  /** The kept note whose words are in the field to be reworded. */
  const editing = signal<Note | null>(null);
  let field: { put: (text: string) => void; clear: () => void } | null = null;
  const stop = () => {
    editing.set(null);
    field?.clear();
  };
  const edit = (n: Note) => {
    editing.set(n);
    field?.put(n.text);
  };
  watchListeners();
  return (
    <View class="gap-(--space-2) bg-surface-container-low px-(--space-3) py-(--space-2)" testID="feedback-foot">
      {/* the field stays at the foot: a new note on the list; on the piece open, what to do with it and a follow-up
          (none once it is settled, until it is opened again) */}
      <If when={focusedItem()} else={<Say editing={editing} stop={stop} control={(c) => (field = c)} />}>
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
        <Batch
          done={() => open.set(false)}
          editing={editing()?.id ?? null}
          onEdit={edit}
          onGone={(ids) => ids.includes(editing()?.id ?? '') && stop()}
          class="gap-(--space-2)"
          style={{ maxHeight: 360 }}
          testID="feedback-batch-list"
        />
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
