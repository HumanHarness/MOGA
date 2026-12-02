// Feedback, all of it in one list (as Figma's comments panel): people's comments, the model's findings and good / bad
// marks on the open composition, newest first. A search and a few chips narrow it when there is a lot; a row takes the
// timeline to where it was said and opens it there; a person's open comment can be settled from its row.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Enter } from '../ui/motion';
import { Button as Press } from 'nsh/base';
import { ButtonGroup, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { cornersOf, ListCard } from '../ui/list';
import { Icon, type IconName, type Tone } from '../ui/icon';
import type { Example, Note } from '../api';
import { dimensions, fmt, listedAsNote, quote, send, settleNote, tell, timeline } from '../store';
import { ExampleMedia } from './assets';
import { SCOPE, where } from './describe';
import { seek } from './feedback';
import { focused, waiting } from './timeline';
import { t as tr } from 'nsh/i18n';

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

const query = signal('');
const state = signal<'open' | 'done' | 'all'>('open');
const kinds = signal<Kind[]>([]);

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
  const count = (s: 'open' | 'done') => all().filter((it) => (s === 'open' ? it.open : !it.open)).length;
  const toggle = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="px-(--space-4)">
        <TextField
          value={query()}
          onChange={query.set}
          icon="search"
          label={tr('comments.search')}
          placeholder={tr('comments.search_hint')}
          testID="comments-search"
        />
      </View>
      <View class="flex-row flex-wrap items-center gap-(--space-2) px-(--space-4)">
        <Chip label={tr('comments.open', { n: count('open') })} selected={state() === 'open'} onPress={() => state.set('open')} testID="comments-open" />
        <Chip label={tr('comments.done', { n: count('done') })} selected={state() === 'done'} onPress={() => state.set('done')} testID="comments-done" />
        <Chip label={tr('comments.all')} selected={state() === 'all'} onPress={() => state.set('all')} testID="comments-all" />
      </View>
      <View class="flex-row flex-wrap items-center gap-(--space-2) px-(--space-4)">
        {KINDS.map((k) => (
          <Chip label={k.label} icon={k.icon} selected={kinds().includes(k.kind)} onPress={() => toggle(k.kind)} testID={`comments-kind-${k.kind}`} />
        ))}
      </View>
      <Scroll class="flex-1" contentClass="gap-(--space-4) px-(--space-4) pt-(--space-1) pb-(--space-6)" testID="comments">
        {/* the list comes in once there is something in it, not in a cut: open feedback, then resolved, each a list card */}
        <If when={shown().length > 0}>
          <Enter class="gap-(--space-4)">
            {(['open', 'done'] as const).map((g) => {
              const rows = shown().filter((it) => (g === 'open' ? it.open : !it.open));
              return rows.length ? (
                <View class="gap-(--space-2)" testID={`comments-${g}-card`}>
                  <If when={state() === 'all'}>
                    <Text class="px-(--space-1) tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
                      {tr(`comments.${g}`, { n: rows.length })}
                    </Text>
                  </If>
                  <ListCard>
                    {rows.map((it, i) => (
                      <Row it={it} fps={timeline()?.fps ?? 30} index={i} count={rows.length} />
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

/** When it was said, as a clock time today or a date before. */
function saidAt(at?: string) {
  const d = at ? new Date(at) : undefined;
  if (!d || Number.isNaN(d.getTime())) return '';
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/**
 * One piece of feedback, whatever made it (a comment, a finding, a good or bad mark), a row of a list card. The first
 * column is its round badge alone, so every row's words start at the same edge. The second column has three lines:
 * what was said and when it was said; where and when in the video, beside the mark's frame or clip (16:9, at the end);
 * its tags (the verdict, the scores, a change kept for it), with the row's buttons as one connected group at the end,
 * there whether it has tags or not. Resolved, it is one line, with the change that fixed it. Pressed, the timeline goes
 * there.
 */
function Row(props: { it: Item; fps: number; index: number; count: number }) {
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
  const mine = it.kind !== 'judge' && !e?.gone && !!id;
  const media = !!e && !!(e.still || e.clip);
  const rule = e?.verdict === 'bad' && !e.guard;
  const shape = cornersOf(props.index, props.count);
  if (!it.open)
    return (
      <View
        class={`flex-row items-center gap-(--space-1) ${shape} ${picked() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-2) pr-(--space-3)`}
        testID={`comment-row-${it.key}`}
      >
        <Press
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
  const said = saidAt(e?.createdAt ?? it.note?.thread?.[0]?.at);
  const actions = [
    ...(rule
      ? [
          {
            icon: 'shield-check' as const,
            label: tr('comments.to_rule'),
            onPress: () => void send(tr('comments.to_rule_prompt'), 'lesson').then(() => quote({ kind: 'example', id: e!.id })),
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
  const label = tr('comments.row', { kind: k.label, text: it.text });
  return (
    <View
      class={`flex-row items-start gap-(--space-4) ${shape} ${picked() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-3) pl-(--space-4) pr-(--space-3)`}
      testID={`comment-row-${it.key}`}
    >
      <View class={`mt-(--space-1) h-8 w-8 items-center justify-center rounded-(--radius-full) ${BADGE[it.kind].box}`}>
        <Icon name={k.icon} size={16} tone={BADGE[it.kind].ink} />
      </View>
      <View class="min-w-0 flex-1 gap-(--space-2)">
        {/* what was said, and when it was said */}
        <Press onPress={go} selected={picked()} class="flex-row items-start gap-(--space-3) pt-(--space-1)" accessibilityLabel={label}>
          <Text class="min-w-0 flex-1 line-clamp-3 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
            {it.text || when.join(' · ')}
          </Text>
          {said ? (
            <Text class="shrink-0 tabular-nums text-(length:--type-body-small) leading-(--type-body-medium-line) text-muted-foreground">{said}</Text>
          ) : null}
        </Press>
        {/* where and when in the video, beside the picture it was judged on */}
        <View class="flex-row items-start gap-(--space-3)">
          <Press onPress={go} class="min-w-0 flex-1" accessibilityLabel={label}>
            <Text class="truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{when.join(' · ')}</Text>
          </Press>
          {media ? <ExampleMedia e={e!} class="w-24" /> : null}
        </View>
        {/* its tags, and the row's buttons at the end of the line, whether there are tags or not */}
        <If when={actions.length || verdict || scores().length || e?.guard || kept || back}>
          <View class="flex-row items-center gap-(--space-3)">
            <View class="min-w-0 flex-1 flex-row flex-wrap items-center gap-(--space-1)">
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
            {actions.length ? <ButtonGroup items={actions} testID={`comment-actions-${it.key}`} /> : null}
          </View>
        </If>
      </View>
    </View>
  );
}
