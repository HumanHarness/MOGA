// What agents changed and no one has looked at yet. The 反馈与历史 panel's header counts it with a chip that shows what
// waits; the panel holds the change the compare tab looks at (how the two are looked at, and each element
// to keep or take back on its own), so the preview has no panel of its own beside the picture and the frames keep all
// the room.
import { Text, View } from 'nsh';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { ListCard, ListRow } from '../ui/list';
import { server, type Unit } from '../api';
import { composition, lint } from '../store';
import { openSide } from '../panels';
import {
  badgeOf,
  batches,
  focused,
  KIND_ICON,
  loadPending,
  openCompare,
  pending,
  pendingLoaded,
  queue,
  RejectCard,
  rejecting,
  skip,
  unitName,
  UnitChips,
  unitWhat,
  Verdict,
} from './review';
import { chipText, CompareControls, CompareSettings, comparing, stepBy, stepPlace, target, units } from './compare';
import { locked } from './beta';
import { HistoryScope } from './history';
import { Tune, tunes } from './tune';
import { t as tr } from 'nsh/i18n';
import { perScope, scopeEffect } from '../scope';

/** Opens the 反馈与历史 panel, where what waits for a look is marked 待看. */
export function showWaiting() {
  openSide('history');
}
// something new waits: the panel comes up on it, once per batch (what already waited at launch does not)
const seen = perScope(() => ({ keys: null as Set<string> | null }));
scopeEffect(() => {
  if (!pendingLoaded()) return;
  const keys = batches()
    .filter((b) => b.pending.length)
    .map((b) => `${b.from}..${b.to}`);
  const was = seen().keys;
  if (was && keys.some((k) => !was.has(k))) openSide('history');
  seen().keys = new Set(keys);
});

// what waits is asked again whenever the server changes: the first ask can go out before the saved server is read, and
// fail. Not over the beta lock: the list is the slowest thing the Studio asks for on opening, and the invite code goes
// first
scopeEffect(() => {
  server();
  if (locked()) return;
  void loadPending();
});

/** At the right of the 反馈与历史 panel's header, an icon and a figure each: how many elements wait for a look (it
 * shows them), and what the checks found in the composition on screen. Their words are in the tooltip. */
export function HistoryCounts() {
  const checks = () => {
    const l = lint();
    if (!l) return null;
    if (l.errors) return { n: l.errors, hint: tr('preview.errors', { n: l.errors }), tone: 'bad' as const, icon: 'circle-exclamation-point' as const };
    if (l.warnings) return { n: l.warnings, hint: tr('preview.warnings', { n: l.warnings }), tone: 'neutral' as const, icon: 'shield-check' as const };
    return { n: 0, hint: tr('preview.checks_pass'), tone: 'good' as const, icon: 'shield-check' as const };
  };
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <If when={queue().length}>
        <Chip
          label={String(queue().length)}
          icon="git-compare"
          tone="primary"
          onPress={showWaiting}
          hint={tr('inbox.waiting', { n: queue().length })}
          testID="review-chip"
        />
      </If>
      <If when={composition() && checks()}>
        <Chip label={String(checks()!.n)} icon={checks()!.icon} tone={checks()!.tone} hint={checks()!.hint} testID="lint-status" />
      </If>
      <CompareSettings />
      <HistoryScope />
    </View>
  );
}

/** One element of the change compared, one row of a list card: press it to look at it alone, again to look at the
 * whole step; keep it or take it back. */
function Row(props: { from: string; to: string; title: string; u: Unit; index: number; count: number }) {
  const u = props.u;
  const on = () => focused() === u.id;
  // what opens under the row (its values to tune, or why it is taken back) continues it: small corners where they meet
  const open = () => on() && (rejecting() || tunes(u));
  const under = () => `rounded-t-(--radius-xs) ${props.index === props.count - 1 ? 'rounded-b-(--radius-lg)' : 'rounded-b-(--radius-xs)'}`;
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
        // a verdict on the element looked at goes on to the next one waiting
        trailing={<Verdict from={props.from} to={props.to} u={u} title={props.title} where={on() ? 'focus' : undefined} />}
        onPress={() => (on() ? focused.set(null) : openCompare({ from: props.from, to: props.to, title: props.title, unit: u, instead: true }))}
        selected={on()}
        joined={open()}
        label={tr('review.compare_unit', { name: chipText(u) })}
        pressID={`review-unit-${u.id}`}
      />
      <If when={on() && !rejecting()}>
        <Tune u={u} shape={under()} />
      </If>
      <If when={on() && rejecting()}>
        <RejectCard from={props.from} to={props.to} u={u} shape={under()} />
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

/** At the head of the panel while a compare tab is in front: how the two are looked at, then the elements of the change
 * that wait for a decision (and the one looked at), and a way on to the next one waiting. What is decided already is
 * history: it is taken back or edited from its step in the list below. */
export function Comparing() {
  // only what waits for a decision: what is kept already (or kept by itself) is history, taken back from there
  const shown = () => units().filter((u) => pending(u) || u.id === focused());
  return (
    <If when={comparing() && target()}>
      <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high px-(--space-3) py-(--space-4)" testID="review-current">
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <Heading text={target()?.title ?? ''} icon="git-compare" />
          </View>
          {/* the step's elements one by one (↑ ↓ too): where the one looked at is among them */}
          <If when={stepPlace().n > 1}>
            <View class="flex-row items-center">
              <IconButton
                icon="chevron-up"
                label={tr('compare.prev_change')}
                size="sm"
                disabled={stepPlace().k === 0}
                onPress={() => stepBy(-1)}
                testID="compare-prev"
              />
              <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID="compare-place">
                {stepPlace().k < 0 ? String(stepPlace().n) : `${stepPlace().k + 1}/${stepPlace().n}`}
              </Text>
              <IconButton
                icon="chevron-down"
                label={tr('compare.next_change')}
                size="sm"
                disabled={stepPlace().k === stepPlace().n - 1}
                onPress={() => stepBy(1)}
                testID="compare-next-change"
              />
            </View>
          </If>
          <If when={queue().length}>
            <IconButton
              icon="skip-forward"
              label={tr('compare.next_waiting')}
              size="sm"
              onPress={() => skip(target()!.from, target()!.to, focused())}
              testID="compare-next"
            />
          </If>
        </View>
        <CompareControls />
        <If when={shown().length}>
          <ListCard>
            {shown().map((u, k) => (
              <Row from={target()!.from} to={target()!.to} title={target()!.title} u={u} index={k} count={shown().length} />
            ))}
          </ListCard>
        </If>
      </View>
    </If>
  );
}
