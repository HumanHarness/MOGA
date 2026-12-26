// Taking back one element's part of the change compare mode shows: on each layer's row the change touched,
// 撤回此改动 puts the fields the change set on that layer and on what is inside it
// back to their values before it, as a version of its own (review_change rollback, the operation agents call too), so
// undo takes it back like any edit. A field a later edit changed again is kept as it is: the press first lists those
// (the field, its value before the change and now) and offers to revert the rest or to overwrite them anyway. Once
// back, the row says 已撤回 (docs/decisions/studio.md#compare-mode).
import { Scroll, Text, View } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { Unit } from '../api';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { cornersOf } from '../ui/list';
import { scoped } from '../scope';
import { diffUnits, target } from './diff-status';
import { rollback, unitName } from './review';

/** A row's part of the change: its layer's own unit and those of the elements inside the layer, by their path of ids. */
export const rowUnits = (id: string): Unit[] => [...diffUnits()].flatMap(([at, u]) => (at === id || at.startsWith(id + '/') ? [u] : []));
/** Every unit of the row is as it was before the change. */
export const takenBack = (us: readonly Unit[]) => us.length > 0 && us.every((u) => u.now === 'before');

type Ask = { from: string; to: string; units: Unit[] };
/** A revert waiting on the person: some of its fields were changed again since. */
const asking = scoped<Ask | null>(null);

/** Takes those units back, asking first about fields changed again since. */
export function revertUnits(all: readonly Unit[]) {
  const t = target();
  const units = all.filter((u) => u.now !== 'before');
  if (!t || !units.length) return;
  const ask = { from: t.from, to: t.to, units };
  if (units.some((u) => u.conflicts?.length)) return asking.set(ask);
  void rollback(ask.from, ask.to, ask.units);
}

/** Under a changed row: 撤回此改动, or 已撤回 once it is back. */
export function RevertRow(props: { id: string; name: string }) {
  const units = () => rowUnits(props.id);
  return (
    <If when={units().length}>
      <View class="flex-row pl-(--space-6)">
        <If
          when={takenBack(units())}
          else={
            <Press
              onPress={() => revertUnits(units())}
              accessibilityLabel={tr('review.revert_element_to', { name: props.name })}
              class="h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) hover:bg-accent"
              testID={`element-revert-${props.id}`}
            >
              <Icon name="undo-2" size={14} tone="primary" />
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">{tr('review.revert_element')}</Text>
            </Press>
          }
        >
          <View class="h-6 flex-row items-center gap-(--space-1) px-(--space-2)" testID={`element-reverted-${props.id}`}>
            <Icon name="check" size={14} tone="muted-foreground" />
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{tr('review.reverted')}</Text>
          </View>
        </If>
      </View>
    </If>
  );
}

/** A conflict's line: the element, and the field inside it (props.y) unless the change made or took the element whole. */
function fieldOf(u: Unit, path: string) {
  const inside = (u.path && path.startsWith(u.path) ? path.slice(u.path.length) : path).replace(/^\/(attrs\/)?/, '').replaceAll('/', '.');
  return inside ? `${unitName(u)} · ${inside}` : unitName(u);
}
const shown = (v: unknown) => {
  if (v === undefined) return '—';
  // an attribute as the source writes it: `{260}` reads as 260
  const s = typeof v === 'string' ? v.replace(/^\{(.*)\}$/s, '$1') : JSON.stringify(v);
  return s.length > 32 ? `${s.slice(0, 31)}…` : s;
};

/** The fields a later edit changed again, before the revert writes anything: revert the rest, or overwrite them too. */
export function RevertConflicts() {
  const a = () => asking();
  const rows = () => (a()?.units ?? []).flatMap((u) => (u.conflicts ?? []).map((c) => ({ u, c })));
  const go = (force: boolean) => {
    const x = a();
    asking.set(null);
    if (x) void rollback(x.from, x.to, x.units, { force });
  };
  return (
    <Dialog
      open={!!a()}
      onOpenChange={({ open }) => !open && asking.set(null)}
      accessibilityLabel={tr('review.conflict_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="revert-conflicts"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('review.conflict_title')}</Text>
      <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
        {tr('review.conflict_body', { n: rows().length })}
      </Text>
      <Scroll class="shrink" contentClass="gap-(--space-1)">
        {rows().map(({ u, c }, k, all) => (
          <View
            class={`gap-(--space-1) bg-surface-container-highest px-(--space-3) py-(--space-2) ${cornersOf(k, all.length)}`}
            testID={`revert-conflict-${k}`}
          >
            <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{fieldOf(u, c.path)}</Text>
            <View class="flex-row items-center gap-(--space-2)">
              <Text class="min-w-0 shrink truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {`${tr('review.conflict_was')} ${shown(c.before)}`}
              </Text>
              <Icon name="chevron-right" size={14} tone="muted-foreground" />
              <Text class="min-w-0 shrink truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
                {`${tr('review.conflict_now')} ${shown(c.now)}`}
              </Text>
            </View>
          </View>
        ))}
      </Scroll>
      <View class="flex-row flex-wrap justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => asking.set(null)} testID="revert-conflicts-cancel" />
        <Button label={tr('review.conflict_force')} variant="tonal" onPress={() => go(true)} testID="revert-conflicts-force" />
        <Button label={tr('review.conflict_skip')} onPress={() => go(false)} testID="revert-conflicts-skip" />
      </View>
    </Dialog>
  );
}
