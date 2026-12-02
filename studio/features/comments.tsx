// Feedback, all of it in one list (as Figma's comments panel): people's comments, the model's findings and good / bad
// marks on the open composition, newest first. A search and a few chips narrow it when there is a lot; a row takes the
// timeline to where it was said and opens it there; a person's open comment can be settled from its row.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Enter } from '../ui/motion';
import { Button as Press } from 'nsh/base';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Icon, type IconName, type Tone } from '../ui/icon';
import type { Example, Note } from '../api';
import { dimensions, fmt, listedAsNote, quote, send, settleNote, tell, timeline } from '../store';
import { ExampleMedia } from './assets';
import { SCOPE, where } from './describe';
import { clip } from './review';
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
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="comments">
        {/* the list comes in once there is something in it, not in a cut */}
        <If when={shown().length > 0}>
          <Enter class="gap-(--space-1)">
            {shown().map((it) => (
              <Row it={it} fps={timeline()?.fps ?? 30} />
            ))}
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

/** One piece of feedback, whatever made it (a comment, a finding, a good or bad mark): where and when on the first
 * line, what was said under it (when anything was), then its tags in a line that wraps (the verdict, the scores,
 * whether it is settled), nothing cut short. Pressed, the timeline goes there. */
function Row(props: { it: Item; fps: number }) {
  const it = props.it;
  const k = ICON[it.kind];
  const e = it.example;
  const go = () => {
    seek(it.t);
    if (it.note) focused.set(it.note.id);
  };
  // a good or a bad shows in the badge already; a note's or a finding's verdict shows as a chip
  const v = e?.verdict ?? it.note?.verdict;
  const verdict = v === it.kind ? undefined : v;
  const when = e ? [SCOPE(e.scope), where(e)] : [`${fmt(it.t, props.fps)}${it.to !== undefined ? ` – ${fmt(it.to, props.fps)}` : ''}`, it.where];
  // the changes agents made for it: the one kept is its fix, the ones taken back are tries
  const tries = it.note?.attempts ?? [];
  const lastKept = [...tries].reverse().find((a) => a.outcome === 'accepted');
  // the fix: the kept change the person marked resolved with; still open, the last kept change waits for that mark
  const fix = !it.open ? (tries.find((a) => a.fixed) ?? lastKept) : undefined;
  const kept = it.open ? lastKept : undefined;
  const back = tries.filter((a) => a.outcome === 'rolled_back').length;
  const scores = () => Object.entries(e?.scores ?? {}).map(([d, n]) => ({ d, name: dimensions().find((x) => x.id === d)?.name ?? d, n }));
  return (
    <Press
      onPress={go}
      selected={!!it.note && focused() === it.note.id}
      class="flex-row items-start gap-(--space-3) rounded-(--radius) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
      accessibilityLabel={tr('comments.row', { kind: k.label, text: it.text })}
      testID={`comment-row-${it.key}`}
    >
      <View class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${it.open ? BADGE[it.kind].box : 'bg-surface-container-highest'}`}>
        <Icon name={k.icon} size={16} tone={it.open ? BADGE[it.kind].ink : 'muted-foreground'} />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
            {when.filter(Boolean).join(' · ')}
          </Text>
        </View>
        {it.text ? (
          <Text class={`text-(length:--type-body-medium) leading-(--type-body-medium-line) ${it.open ? 'text-foreground' : 'text-muted-foreground'}`}>
            {it.text}
          </Text>
        ) : null}
        <If when={verdict || scores().length || !it.open || e?.gone || e?.guard || tries.length}>
          <View class="flex-row flex-wrap items-center gap-(--space-1) pt-(--space-1)">
            {verdict ? (
              <Chip
                size="sm"
                label={verdict === 'good' ? tr('comments.kind.good') : tr('comments.kind.bad')}
                icon={verdict === 'good' ? 'thumbs-up' : 'thumbs-down'}
                tone={verdict}
              />
            ) : null}
            {scores().map((x) => (
              <Chip size="sm" label={`${x.name} ${x.n}`} icon="star" testID={`score-${it.key}-${x.d}`} />
            ))}
            {e?.guard ? <Chip size="sm" label={tr('comments.guarded', { rule: e.guard.rule })} icon="shield-check" /> : null}
            {e?.gone ? <Chip size="sm" label={tr('comments.gone')} icon="circle-exclamation-point" /> : null}
            {!it.open && !e?.gone && !fix ? <Chip size="sm" label={tr('comments.resolved')} icon="check" /> : null}
            {fix ? (
              <Chip
                size="sm"
                tone="good"
                icon="check"
                label={tr(back ? 'comments.fixed_after' : 'comments.fixed_by', { text: clip(fix.message, 24), n: back + 1 })}
                testID={`fixed-${it.key}`}
              />
            ) : kept ? (
              <Chip size="sm" tone="raised" icon="git-commit-horizontal" label={tr('comments.kept', { text: clip(kept.message, 24) })} testID={`kept-${it.key}`} />
            ) : back ? (
              <Chip size="sm" icon="undo-2" label={tr('comments.tried', { n: back })} testID={`tried-${it.key}`} />
            ) : null}
          </View>
        </If>
      </View>
      {/* a person's own feedback (a comment, a good or bad mark): they say when it is handled, and can take that back */}
      {it.kind !== 'judge' && !e?.gone && (it.note?.id ?? e?.id) ? (
        it.open ? (
          <IconButton
            icon="check"
            label={tr('comments.resolve')}
            size="sm"
            onPress={() => void settleNote((it.note?.id ?? e?.id)!, 'resolved')}
            testID={`resolve-${it.note?.id ?? e?.id}`}
          />
        ) : (
          <IconButton
            icon="rotate-ccw-clock"
            label={tr('comments.reopen')}
            size="sm"
            onPress={() => void settleNote((it.note?.id ?? e?.id)!, 'open')}
            testID={`reopen-${it.note?.id ?? e?.id}`}
          />
        )
      ) : null}
      {e ? (
        <View class="flex-row items-start">
          {e.verdict === 'bad' && !e.guard ? (
            <IconButton
              icon="shield-check"
              label={tr('comments.to_rule')}
              size="sm"
              onPress={() => send(tr('comments.to_rule_prompt'), 'lesson').then(() => quote({ kind: 'example', id: e.id }))}
            />
          ) : null}
          <IconButton
            icon="quote"
            label={tr('chat.quote')}
            size="sm"
            onPress={() => {
              quote({ kind: 'example', id: e.id });
              tell(tr('comments.quoted'));
            }}
            testID={`cite-${e.id}`}
          />
        </View>
      ) : null}
      {/* a mark keeps the frame it was judged on, and a stretch its clip: it plays in place in the last column, after the
          row's buttons, so the words of every row start at the same edge and every picture lines up at the right */}
      {e && (e.still || e.clip) ? <ExampleMedia e={e} class="mt-(--space-1) w-20" /> : null}
    </Press>
  );
}
