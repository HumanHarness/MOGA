// Feedback, all of it in one list (as Figma's comments panel): people's comments, the model's findings and good / bad
// marks on the open composition, newest first. A search and a few chips narrow it when there is a lot; a row takes the
// timeline to where it was said and opens it there; a person's open comment can be settled from its row.
import { computed, Scroll, Text, untracked, View } from 'nsh';
import { Enter } from '../ui/motion';
import { Button as Press } from 'nsh/base';
import { FloatingToolbar, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { cornersOf, ListCard } from '../ui/list';
import { Icon, type IconName, type Tone } from '../ui/icon';
import type { Example, Note } from '../api';
import { dimensions, fmt, listedAsNote, quote, selection, send, settleNote, tell, timeline } from '../store';
import { openSide } from '../panels';
import { ExampleMedia } from './assets';
import { SCOPE, where } from './describe';
import { seek, writing } from './feedback';
import { FeedbackCard } from './preview';
import { focused, NoteDetail, waiting } from './timeline';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopeEffect } from '../scope';
import { spot } from '../ui/spot';

type Kind = 'judge' | 'comment' | 'good' | 'bad';
type Item = { key: string; kind: Kind; t: number; to?: number; text: string; where: string; open: boolean; at: string; note?: Note; example?: Example };
const KINDS: { kind: Kind; label: string; icon: IconName; tone: Tone }[] = (
  [
    ['comment', 'message-square', 'on-primary-container'],
    ['judge', 'sparkles', 'muted-foreground'],
    ['good', 'thumbs-up', 'good-strong'],
    ['bad', 'thumbs-down', 'destructive'],
  ] as const
).map(([kind, icon, tone]) => ({
  kind,
  icon,
  tone,
  get label() {
    return tr(`comments.kind.${kind}`);
  },
}));
/** The round badge each row leads with, as History's rows lead with who made them: a person's note, the AI's, a good or a bad. */
const BADGE: Record<Kind, { box: string; ink: Tone }> = {
  comment: { box: 'bg-secondary-container', ink: 'on-secondary-container' },
  judge: { box: 'bg-primary-container', ink: 'on-primary-container' },
  good: { box: 'bg-good', ink: 'good-foreground' },
  bad: { box: 'bg-bad', ink: 'bad-foreground' },
};
const ICON = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<Kind, (typeof KINDS)[number]>;

const query = scoped('');
const state = scoped<'open' | 'done' | 'all'>('open');
const kinds = scoped<Kind[]>([]);
/** The panel's guide is done: its search and chips go back to showing what is open. */
export function resetComments() {
  query.set('');
  state.set('open');
  kinds.set([]);
}

const whereOf = (x: { scene?: string; layer?: string; track?: string; scope?: string }) =>
  x.layer
    ? tr('comments.at_layer', { name: x.layer })
    : x.track
      ? tr('comments.at_track', { name: x.track })
      : x.scene
        ? tr('comments.at_scene', { name: x.scene })
        : '';

function items(): Item[] {
  const tl = timeline();
  if (!tl) return [];
  const notes: Item[] = tl.notes
    .filter((n) => !n.lost && listedAsNote(n))
    .map((n) => ({
      key: `note-${n.id}`,
      kind: n.author === 'judge' ? 'judge' : 'comment',
      t: n.t,
      to: n.to,
      text: n.text,
      where: whereOf(n),
      open: waiting(n) || n.review === 'waiting',
      at: n.thread?.[n.thread.length - 1]?.at ?? n.id,
      note: n,
      ...(n.mark ? { example: tl.examples.find((e) => e.id === n.id) } : {}),
    }));
  const said = new Set(notes.map((n) => n.note!.id));
  const marks: Item[] = tl.examples
    .filter((e) => !said.has(e.id))
    .map((e) => ({
      key: `example-${e.id}`,
      kind: e.verdict === 'good' ? 'good' : 'bad',
      t: e.from ?? e.t ?? tl.scenes.find((s) => s.id === e.scene)?.start ?? 0,
      to: e.to,
      text: e.note,
      where: e.scope === 'composition' ? tr('scope.composition') : whereOf(e),
      open: !e.gone && e.status !== 'resolved',
      at: e.createdAt,
      example: e,
    }));
  return [...notes, ...marks];
}

// something picked is something to say about: the panel comes up (shown again if hidden, in front of its tabs)
scopeEffect(() => {
  if (selection()) untracked(() => openSide('comments'));
});

/** Is a piece of feedback about what is picked: the same elements, or with none picked, the same scene. */
function about(it: Item): boolean {
  const s = selection();
  if (!s) return false;
  const names = new Set(s.layers?.length ? s.layers : s.layer ? [s.layer] : []);
  const x = it.note ?? it.example;
  if (!x) return false;
  const layers = [x.layer, ...(it.example?.layers ?? [])].filter((l): l is string => !!l);
  return names.size ? layers.some((l) => names.has(l)) : !!s.scene && x.scene === s.scene;
}

/** The head of the panel: the card to say something about what is picked, or a line saying how to pick something. */
function Compose() {
  return (
    <View>
      <If when={selection() || writing()}>
        <View class="rounded-(--radius-lg) bg-surface-container-high p-(--space-5)" testID="feedback-compose">
          <FeedbackCard />
        </View>
      </If>
      <If when={!selection() && !writing() && timeline()?.composition}>
        <View
          ref={spot('feedback-hint')}
          class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high px-(--space-5) py-(--space-4)"
          testID="feedback-hint"
        >
          <Icon name="scan" size={16} tone="muted-foreground" />
          <Text class="min-w-0 flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
            {tr('comments.pick_hint')}
          </Text>
        </View>
      </If>
    </View>
  );
}

export function CommentsPane() {
  const all = computed(items);
  const shown = computed(() => {
    const q = query().trim().toLowerCase();
    return all()
      .filter((it) => (state() === 'all' ? true : state() === 'open' ? it.open : !it.open))
      .filter((it) => !kinds().length || kinds().includes(it.kind))
      .filter((it) => !q || `${it.text} ${it.where}`.toLowerCase().includes(q))
      .sort((a, b) => a.t - b.t);
  });
  /** The first group with rows in it, whose first row the guide points at. */
  const firstGroup = () =>
    (['here', 'open', 'done'] as const).find((g) => shown().some((it) => (g === 'here' ? about(it) : !about(it) && (g === 'open' ? it.open : !it.open))));
  const count = (s: 'open' | 'done') => all().filter((it) => (s === 'open' ? it.open : !it.open)).length;
  const toggle = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  return (
    <View class="flex-1">
      {/* one scroll: the card at the head, then search and filters, then the list, so a tall card never hides the list */}
      <Scroll class="flex-1" contentClass="gap-(--space-4) px-(--space-4) pt-(--space-1) pb-(--space-6)" testID="comments">
        <Compose />
        <View class="gap-(--space-2)">
          <View>
            <TextField
              value={query()}
              onChange={query.set}
              icon="search"
              label={tr('comments.search')}
              placeholder={tr('comments.search_hint')}
              testID="comments-search"
            />
          </View>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <Chip label={tr('comments.open', { n: count('open') })} selected={state() === 'open'} onPress={() => state.set('open')} testID="comments-open" />
            <Chip label={tr('comments.done', { n: count('done') })} selected={state() === 'done'} onPress={() => state.set('done')} testID="comments-done" />
            <Chip label={tr('comments.all')} selected={state() === 'all'} onPress={() => state.set('all')} testID="comments-all" />
          </View>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {KINDS.map((k) => (
              <Chip label={k.label} icon={k.icon} selected={kinds().includes(k.kind)} onPress={() => toggle(k.kind)} testID={`comments-kind-${k.kind}`} />
            ))}
          </View>
        </View>
        {/* the list comes in once there is something in it, not in a cut: open feedback, then resolved, each a list card */}
        <If when={shown().length > 0}>
          <Enter class="gap-(--space-4)">
            {/* what was said about the picked elements first, then the rest: open, then resolved */}
            {(['here', 'open', 'done'] as const).map((g) => {
              const rows = shown().filter((it) => (g === 'here' ? about(it) : !about(it) && (g === 'open' ? it.open : !it.open)));
              return rows.length ? (
                <View class="gap-(--space-2)" testID={`comments-${g}-card`}>
                  <If when={g === 'here' || state() === 'all' || shown().some(about)}>
                    <Text class="px-(--space-1) tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
                      {g === 'here' ? tr('comments.here', { n: rows.length }) : tr(`comments.${g}`, { n: rows.length })}
                    </Text>
                  </If>
                  <ListCard>
                    {rows.map((it, i) => (
                      <Row it={it} fps={timeline()?.fps ?? 30} index={i} count={rows.length} first={i === 0 && g === firstGroup()} />
                    ))}
                  </ListCard>
                </View>
              ) : null;
            })}
          </Enter>
        </If>
        <If when={!shown().length}>
          <Empty
            icon="sticky-note"
            title={all().length ? tr('comments.no_match') : tr('comments.none')}
            body={all().length ? tr('comments.no_match_body') : tr('comments.none_body')}
          />
        </If>
      </Scroll>
    </View>
  );
}

/** The row the pointer is over: its toolbar floats over it. */
const hovered = scoped<string | null>(null);

/**
 * One piece of feedback, whatever made it (a comment, a finding, a good or bad mark), a row of a list card. The first
 * column is always its round badge, so every row's words start at the same edge; a mark's frame or clip sits in a
 * fixed column at the end. What was said leads, where and when under it, then its tags. What one does with it (make
 * it a rule, quote it, mark it resolved) is a floating toolbar over the row's top right while the pointer is on it (or
 * while it is the one picked, for touch). Resolved, it is one line, with the change that fixed it. Pressed, the
 * timeline goes there.
 */
function Row(props: { it: Item; fps: number; index: number; count: number; first?: boolean }) {
  const it = props.it;
  const k = ICON[it.kind];
  const e = it.example;
  const id = it.note?.id ?? e?.id;
  const go = () => {
    seek(it.t);
    if (it.note) focused.set(it.note.id);
  };
  // a good or a bad shows in the badge already; a note's or a finding's verdict shows as a chip
  const v = e?.verdict ?? it.note?.verdict;
  const verdict = v === it.kind ? undefined : v;
  const when = (e ? [SCOPE(e.scope), where(e)] : [`${fmt(it.t, props.fps)}${it.to !== undefined ? ` – ${fmt(it.to, props.fps)}` : ''}`, it.where]).filter(
    Boolean,
  );
  // the changes agents made for it: the one it was resolved with is its fix, the ones taken back are tries
  const tries = it.note?.attempts ?? [];
  const lastKept = [...tries].reverse().find((a) => a.outcome === 'accepted');
  const fix = !it.open ? (tries.find((a) => a.fixed) ?? lastKept) : undefined;
  const kept = it.open ? lastKept : undefined;
  const back = tries.filter((a) => a.outcome === 'rolled_back').length;
  const scores = () => Object.entries(e?.scores ?? {}).map(([d, n]) => ({ d, name: dimensions().find((x) => x.id === d)?.name ?? d, n }));
  const picked = () => !!it.note && focused() === it.note.id;
  const tools = () => hovered() === it.key || picked();
  const mine = it.kind !== 'judge' && !e?.gone && !!id;
  const media = !!e && !!(e.still || e.clip);
  const rule = e?.verdict === 'bad' && !e.guard;
  const tagged = () => !!(verdict || scores().length || e?.guard || kept || back);
  const shape = cornersOf(props.index, props.count);
  if (!it.open)
    return (
      <View
        class={`flex-row items-center gap-(--space-1) ${shape} ${picked() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-2) pr-(--space-3)`}
        testID={`comment-row-${it.key}`}
      >
        <Press
          ref={spot(props.first ? 'comment-first' : undefined, () => go)}
          onPress={go}
          selected={picked()}
          class="min-w-0 flex-1 flex-row items-center gap-(--space-4) py-(--space-1) pl-(--space-4) pr-(--space-2)"
          accessibilityLabel={tr('comments.row', { kind: k.label, text: it.text })}
        >
          <View class="w-8 items-center">
            <View class="h-6 w-6 items-center justify-center rounded-(--radius-full) bg-surface-container-high">
              <Icon name={fix ? 'check' : k.icon} size={16} tone={fix ? 'good-strong' : 'muted-foreground'} />
            </View>
          </View>
          <View class="min-w-0 flex-1">
            <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{it.text || when.join(' · ')}</Text>
            <Text
              class={`truncate text-(length:--type-body-small) leading-(--type-body-small-line) ${fix ? 'text-good-strong' : 'text-muted-foreground'}`}
              testID={fix ? `fixed-${it.key}` : undefined}
            >
              {fix
                ? tr(back ? 'comments.fixed_after' : 'comments.fixed_by', { text: fix.message, n: back + 1 })
                : `${e?.gone ? tr('comments.gone') : tr('comments.resolved')} · ${when.join(' · ')}`}
            </Text>
          </View>
        </Press>
        {mine ? (
          <IconButton icon="rotate-ccw-clock" label={tr('comments.reopen')} size="sm" onPress={() => void settleNote(id!, 'open')} testID={`reopen-${id}`} />
        ) : null}
      </View>
    );
  const actions = [
    ...(rule
      ? [
          {
            icon: 'shield-check' as const,
            label: tr('comments.to_rule'),
            onPress: () => {
              const w = here();
              void send(tr('comments.to_rule_prompt'), 'lesson').then(() => w.run(() => quote({ kind: 'example', id: e!.id })));
            },
            testID: `rule-${e!.id}`,
          },
        ]
      : []),
    // every row can be quoted into the message being written: a mark as itself, a comment or a finding as its note
    ...(e || (it.note && timeline()?.composition)
      ? [
          {
            icon: 'quote' as const,
            label: tr('chat.quote'),
            onPress: () => {
              quote(e ? { kind: 'example', id: e.id } : { kind: 'note', composition: timeline()!.composition!, id: it.note!.id });
              tell(tr('comments.quoted'));
            },
            testID: `cite-${id}`,
          },
        ]
      : []),
    ...(mine ? [{ icon: 'check' as const, label: tr('comments.resolve'), onPress: () => void settleNote(id!, 'resolved'), testID: `resolve-${id}` }] : []),
  ];
  return (
    <View
      class={`relative ${shape} ${picked() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-3) pr-(--space-3)`}
      onMouseEnter={() => hovered.set(it.key)}
      onMouseLeave={() => hovered() === it.key && hovered.set(null)}
      testID={`comment-row-${it.key}`}
    >
      <View class="flex-row items-start gap-(--space-1)">
        <Press
          ref={spot(props.first ? 'comment-first' : undefined, () => go)}
          onPress={go}
          selected={picked()}
          class="min-w-0 flex-1 flex-row items-start gap-(--space-4) py-(--space-1) pl-(--space-4) pr-(--space-2)"
          accessibilityLabel={tr('comments.row', { kind: k.label, text: it.text })}
        >
          <View class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${BADGE[it.kind].box}`}>
            <Icon name={k.icon} size={16} tone={BADGE[it.kind].ink} />
          </View>
          <View class="min-w-0 flex-1 gap-(--space-1)">
            {/* what was said takes the whole width; under it, where and when and the tags */}
            {it.text ? <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{it.text}</Text> : null}
            <View class="min-w-0 gap-(--space-1)">
              <Text class="truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {when.join(' · ')}
              </Text>
              <If when={tagged()}>
                <View class="flex-row flex-wrap items-center gap-(--space-1)">
                  {verdict ? (
                    <Chip
                      size="sm"
                      label={verdict === 'good' ? tr('comments.kind.good') : tr('comments.kind.bad')}
                      icon={verdict === 'good' ? 'thumbs-up' : 'thumbs-down'}
                      tone={verdict}
                    />
                  ) : null}
                  {scores().length ? (
                    <Chip
                      size="sm"
                      icon="star"
                      label={scores()
                        .map((x) => `${x.name} ${x.n}`)
                        .join(' · ')}
                      testID={`scores-${it.key}`}
                    />
                  ) : null}
                  {e?.guard ? <Chip size="sm" label={tr('comments.guarded', { rule: e.guard.rule })} icon="shield-check" /> : null}
                  {kept ? (
                    <Chip size="sm" tone="raised" icon="clock" label={tr('comments.kept', { text: kept.message })} testID={`kept-${it.key}`} />
                  ) : back ? (
                    <Chip size="sm" icon="undo-2" label={tr('comments.tried', { n: back })} testID={`tried-${it.key}`} />
                  ) : null}
                </View>
              </If>
            </View>
          </View>
        </Press>
        {/* a mark keeps the frame it was judged on, and a stretch its clip: one fixed column at the end, so the words of
          every row start and end at the same edges */}
        {media ? <ExampleMedia e={e!} class="mt-(--space-1) w-16" /> : null}
      </View>
      {/* picked (here or on the timeline), a comment opens in its row: its thread, the verdict on a fix, a follow-up */}
      <If when={picked() && !!it.note}>
        <View class="pt-(--space-2) pr-(--space-2)" style={{ paddingLeft: 56 }}>
          <NoteDetail />
        </View>
      </If>
      {/* what one does with it floats on the row's top edge, at the right, while the pointer is on it (or it is picked,
          for touch): a toolbar mounted on the row, over the row above and the row's own top padding (36 px tall, 28 up), so it hides neither the words nor the picture */}
      <If when={tools() && actions.length}>
        <View class="absolute right-(--space-4)" style={{ top: -28 }}>
          <FloatingToolbar items={actions} testID={`comment-actions-${it.key}`} />
        </View>
      </If>
    </View>
  );
}
