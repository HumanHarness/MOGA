// Feedback on the open composition, the parts the 反馈与历史 panel (feedback-history.tsx) is made of: people's comments,
// the model's findings and good / bad marks, each a row that takes the timeline to where it was said and opens it
// there; a person's open comment can be settled from its row. The card at the panel's head says something new about
// what is picked.
import { Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, FloatingToolbar, IconButton, VerdictSplit } from '../ui/button';
import { Chip } from '../ui/chip';
import { cornersOf } from '../ui/list';
import { Icon, type IconName, type Tone } from '../ui/icon';
import type { Example, Note } from '../api';
import { dimensions, fmt, listedAsNote, playhead, quote, selection, send, settleNote, tell, timeline } from '../store';
import { openSide } from '../panels';
import { ExampleMedia } from './assets';
import { SCOPE, where } from './describe';
import { pickFrame, quoteSelection, seek, writing } from './feedback';
import { FeedbackCard } from './preview';
import { focused, NoteDetail, waiting } from './timeline';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopeEffect } from '../scope';
import { spot } from '../ui/spot';

type Kind = 'judge' | 'comment' | 'good' | 'bad';
export type Item = { key: string; kind: Kind; t: number; to?: number; text: string; where: string; open: boolean; at: string; note?: Note; example?: Example };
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

const whereOf = (x: { scene?: string; layer?: string; track?: string; scope?: string }) =>
  x.layer
    ? tr('comments.at_layer', { name: x.layer })
    : x.track
      ? tr('comments.at_track', { name: x.track })
      : x.scene
        ? tr('comments.at_scene', { name: x.scene })
        : '';

export function items(): Item[] {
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
  if (selection()) untracked(() => openSide('history'));
});

/** The head of the panel: the card to say something about what is picked, or a line saying how to pick something. */
export function Compose() {
  return (
    <View>
      <If when={selection() || writing()}>
        <View class="rounded-(--radius-lg) bg-surface-container-high p-(--space-5)" testID="feedback-compose">
          <FeedbackCard />
        </View>
      </If>
      <If when={!selection() && !writing() && timeline()?.composition}>
        {/* nothing picked: say something about the frame at the playhead, quote it, or judge it, in one press */}
        <View ref={spot('feedback-hint')} class="gap-(--space-2)" testID="feedback-hint">
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <Button
              label={tr('common.comment')}
              icon="message-square-plus"
              variant="tonal"
              size="sm"
              onPress={() => {
                pickFrame();
                writing.set('note');
              }}
              testID="feedback-comment"
            />
            <Button label={tr('common.quote')} icon="quote" variant="tonal" size="sm" onPress={() => quoteSelection(null)} testID="feedback-quote" />
            <View class="flex-1" />
            <VerdictSplit
              value={null}
              onChange={(v) => {
                pickFrame();
                writing.set(v ?? 'note');
              }}
              labels={{ good: tr('common.good'), bad: tr('common.bad') }}
              testIDs={{ good: 'feedback-good', bad: 'feedback-bad' }}
            />
          </View>
          <Text class="px-(--space-1) tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr('comments.pick_hint', { t: playhead().toFixed(2) })}
          </Text>
        </View>
      </If>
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
export function FeedbackRow(props: { it: Item; fps: number; index: number; count: number; first?: boolean }) {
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
