// What agents changed and no one has looked at yet, as a list in a side panel of the preview's own, beside the picture
// like the one for comments, never over it: grouped by batch (a reply in a conversation here, or an agent outside over
// MCP or the CLI), each element a row to keep or take back on its own. A row opens that element before and after in the
// compare tab; the panel stays beside it, with how the two are looked at, so the frames keep the height. A chip in the
// preview's toolbar counts what waits and shows or hides the panel.
import { computed, effect, Scroll, Storage, Text, View } from 'nsh';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { Empty } from '../ui/surface';
import { ListCard, ListRow } from '../ui/list';
import { server, type Batch, type Unit } from '../api';
import {
  batches,
  focused,
  badgeOf,
  pendingLoaded,
  KIND_ICON,
  loadPending,
  openCompare,
  queue,
  RejectCard,
  rejecting,
  skip,
  sourceOf,
  unitName,
  UnitChips,
  unitWhat,
  Verdict,
} from './review';
import { chipText, CompareControls, comparing, target, units } from './compare';
import { locked } from './beta';
import { when } from './history';
import { t as tr } from 'nsh/i18n';
import { onScope, perScope, scoped, scopeEffect } from '../scope';

/** Whether the panel shows. It opens by itself when something new waits, once per batch; a person closes it. */
export const reviewOpen = scoped(false);
onScope((w) => void Storage.getItem('moga.review-side').then((v) => v === 'open' && reviewOpen.of(w).set(true)));
export function toggleReview(on = !reviewOpen()) {
  reviewOpen.set(on);
  void Storage.setItem('moga.review-side', on ? 'open' : 'closed');
}
const seen = perScope(() => ({ keys: null as Set<string> | null }));
scopeEffect(() => {
  if (!pendingLoaded()) return;
  const keys = batches()
    .filter((b) => b.pending.length)
    .map((b) => `${b.from}..${b.to}`);
  // the first answer is what already waited at launch: only a batch that arrives after it opens the panel
  const was = seen().keys;
  if (was && keys.some((k) => !was.has(k))) reviewOpen.set(true);
  seen().keys = new Set(keys);
});

export function openBatch(b: Batch) {
  openCompare({ from: b.from, to: b.to, title: sourceOf(b), unit: b.pending[0] });
}

/** In the preview's toolbar: how many elements wait for a look; it shows or hides the panel. */
export function ReviewChip() {
  // asked again whenever the server changes: the first ask can go out before the saved server is read, and fail.
  // Not over the beta lock: the list is the slowest thing the Studio asks for on opening, and the invite code goes first
  effect(() => {
    server();
    if (locked()) return;
    void loadPending();
  });
  return (
    <If when={queue().length || reviewOpen()}>
      <Chip
        label={queue().length ? tr('inbox.waiting', { n: queue().length }) : tr('inbox.title')}
        icon="git-compare"
        tone={queue().length && !reviewOpen() ? 'primary' : 'neutral'}
        selected={reviewOpen()}
        onPress={() => toggleReview()}
        testID="review-chip"
      />
    </If>
  );
}

/** One element, one row of a list card: press it to see it before and after; keep it or take it back on its own. */
function Row(props: { from: string; to: string; title: string; u: Unit; index: number; count: number }) {
  const u = props.u;
  const here = () => target()?.from === props.from && target()?.to === props.to;
  const on = () => here() && focused() === u.id;
  return (
    <>
      <ListRow
        index={props.index}
        count={props.count}
        icon={KIND_ICON[u.kind]}
        badge={badgeOf(u)}
        headline={unitName(u)}
        supporting={[u.scene && u.kind === 'layer' ? u.scene : '', unitWhat(u)].filter(Boolean).join(' · ')}
        chips={<UnitChips u={u} from={props.from} to={props.to} />}
        // in the compare tab, a verdict on the element looked at goes on to the next one waiting
        trailing={<Verdict from={props.from} to={props.to} u={u} title={props.title} where={on() ? 'focus' : undefined} />}
        onPress={() => openCompare({ from: props.from, to: props.to, title: props.title, unit: u, instead: true })}
        selected={on()}
        label={tr('review.compare_unit', { name: chipText(u) })}
        pressID={`review-unit-${u.id}`}
      />
      <If when={on() && rejecting()}>
        <RejectCard from={props.from} to={props.to} u={u} />
      </If>
    </>
  );
}

function Heading(props: { text: string; icon: IconName }) {
  return (
    <View class="flex-row items-center gap-(--space-2) px-(--space-2)">
      <View class="h-6 w-6 items-center justify-center rounded-(--radius-full) bg-primary-container">
        <Icon name={props.icon} size={16} tone="on-primary-container" />
      </View>
      <Text class="line-clamp-2 flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">
        {props.text}
      </Text>
    </View>
  );
}

/** A batch waiting for a look: who, when, what they said they did, and each element still waiting. */
function Group(props: { b: Batch }) {
  const b = props.b;
  return (
    <View class="gap-(--space-1)" testID={`review-batch-${b.to}`}>
      <Heading text={`${sourceOf(b)} · ${when(b.at)}`} icon="bot" />
      {b.messages.length ? (
        <Text class="line-clamp-2 tabular-nums px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {b.messages.join(tr('inbox.then'))}
        </Text>
      ) : null}
      <ListCard>
        {b.pending.map((u, k) => (
          <Row from={b.from} to={b.to} title={sourceOf(b)} u={u} index={k} count={b.pending.length} />
        ))}
      </ListCard>
    </View>
  );
}

/** Beside the preview: in a compare tab, how to look and the change looked at, element by element; then everything
 * agents changed that still waits for a look, newest batch first. */
export function ReviewSide() {
  // the change in the compare tab has its own section: the other batches waiting come under it
  const others = computed(() => {
    // what the compare tab shows already (its own section) is not listed twice
    const shown = new Set(comparing() ? units().map((u) => u.id) : []);
    return batches()
      .map((b) => {
        const t = target();
        const same = !!t && (b.to === t.to || b.commits.includes(t.to));
        return same ? { ...b, pending: b.pending.filter((u) => !shown.has(u.id)) } : b;
      })
      .filter((b) => b.pending.length);
  });
  return (
    <View class="w-96 pl-(--space-3)" testID="review-side">
      <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container">
        <View class="flex-row items-center gap-(--space-2) px-(--space-5) pt-(--space-3) pb-(--space-1)">
          <Text class="flex-1 tabular-nums text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">
            {queue().length ? tr('inbox.title_n', { n: queue().length }) : tr('inbox.title')}
          </Text>
          <If when={comparing() && queue().length}>
            <IconButton
              icon="skip-forward"
              label={tr('compare.next_waiting')}
              size="sm"
              onPress={() => skip(target()!.from, target()!.to, focused())}
              testID="compare-next"
            />
          </If>
          <If when={!comparing()}>
            <IconButton icon="x" label={tr('inbox.close')} size="sm" onPress={() => toggleReview(false)} testID="review-close" />
          </If>
        </View>
        <Scroll class="flex-1" contentClass="gap-(--space-5) px-(--space-4) pt-(--space-3) pb-(--space-6)">
          <If when={comparing() && target()}>
            <View class="gap-(--space-3)" testID="review-current">
              <View class="px-(--space-2)">
                <CompareControls />
              </View>
              <View class="gap-(--space-1)">
                <Heading text={target()?.title ?? ''} icon="git-compare" />
                <ListCard>
                  {units().map((u, k) => (
                    <Row from={target()!.from} to={target()!.to} title={target()!.title} u={u} index={k} count={units().length} />
                  ))}
                </ListCard>
              </View>
            </View>
          </If>
          {others().map((b) => (
            <Group b={b} />
          ))}
          <If when={!others().length && !comparing()}>
            <Empty icon="check-check" title={tr('review.all_done')} body={tr('inbox.empty_body')} />
          </If>
        </Scroll>
      </View>
    </View>
  );
}
