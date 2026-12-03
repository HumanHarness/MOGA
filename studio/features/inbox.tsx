// What agents changed and no one has looked at yet. The 反馈与历史 panel's header counts it with a chip that shows what
// waits; the panel holds the change the compare tab looks at (how the two are looked at, and each element
// to keep or take back on its own), so the preview has no panel of its own beside the picture and the frames keep all
// the room.
import { Text, View } from 'nsh';
import { NumberField, Slider } from '../ui/scrub';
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
  tuning,
  Verdict,
} from './review';
import { chipText, CompareControls, comparing, target, units } from './compare';
import { locked } from './beta';
import { fieldName, HistoryScope } from './history';
import { t as tr } from 'nsh/i18n';
import { perScope, scoped, scopeEffect } from '../scope';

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
      <HistoryScope />
    </View>
  );
}

/** A number the change set, as a path to it, with what it was before (if it was a number) and what the agent set. */
type Knob = { path: string; before?: number; after: number };
/** Every number a change set inside its fields, down to the leaves (a field can be a whole props object). */
function knobsOf(u: Unit): Knob[] {
  const out: Knob[] = [];
  const walk = (path: string, before: unknown, after: unknown) => {
    if (typeof after === 'number' && Number.isFinite(after)) {
      if (before !== after) out.push({ path, after, ...(typeof before === 'number' ? { before } : {}) });
    } else if (after && typeof after === 'object' && !Array.isArray(after))
      for (const [k, v] of Object.entries(after)) walk(`${path}/${k}`, (before as Record<string, unknown> | undefined)?.[k], v);
  };
  for (const f of u.fields) if (f.path !== '/') walk(f.path, f.before, f.after);
  return out;
}
/** A slider's reach around the agent's value: as far again as the change went, and never less than the value's own size. */
function reach(k: Knob) {
  const lo = Math.min(k.after, k.before ?? k.after);
  const hi = Math.max(k.after, k.before ?? k.after);
  if (lo >= 0 && hi <= 1) return { min: 0, max: 1, step: 0.01 };
  const span = Math.max(hi - lo, Math.abs(k.after) * 0.5, 10);
  const whole = Number.isInteger(k.after) && (k.before === undefined || Number.isInteger(k.before));
  const min = lo - span < 0 && lo >= 0 ? 0 : Math.floor(lo - span);
  return { min, max: Math.ceil(hi + span), step: whole ? 1 : 0.1 };
}
const short = (path: string) =>
  fieldName(path)
    .split(' › ')
    .at(-1)!
    .replace(/^props\./, '');
const shown = (n: number, step: number) => (step >= 1 ? String(Math.round(n)) : n.toFixed(2).replace(/\.?0+$/, ''));

/**
 * Under the element looked at, while it waits: the numbers the agent set, each on a slider to tune it a little before
 * keeping it (a position a little off, a size a little small). The after side of the compare follows the slider; keeping
 * the element keeps these values, and the agent hears what it set and what the person set instead.
 */
function Tune(props: { u: Unit }) {
  const knobs = knobsOf(props.u);
  const value = (k: Knob) => tuning()?.values[k.path] ?? k.after;
  const set = (k: Knob, v: number) => {
    const values = { ...(tuning()?.unit === props.u.id ? tuning()!.values : {}) };
    if (v === k.after) delete values[k.path];
    else values[k.path] = v;
    tuning.set(Object.keys(values).length ? { unit: props.u.id, values } : null);
  };
  return (
    <If when={knobs.length && props.u.composition && props.u.file.startsWith('compositions/') && pending(props.u)}>
      <View class="gap-(--space-2) rounded-(--radius) bg-surface-container px-(--space-4) py-(--space-3)" testID={`tune-${props.u.id}`}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('review.tune_hint')}</Text>
        {knobs.map((k) => {
          const r = reach(k);
          const tuned = () => value(k) !== k.after;
          // typed, a number may go past the slider's reach (not below 0 for one that never was, nor past 0–1 for a share)
          const typed = r.max === 1 && r.min === 0 ? r : { ...r, min: r.min >= 0 ? 0 : -1e6, max: 1e6 };
          const name = tr('review.tune_label', { name: short(k.path) });
          return (
            <View class="flex-row items-center gap-(--space-2)">
              <View class="w-20 min-w-0">
                <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{short(k.path)}</Text>
                <If when={tuned()}>
                  <Text
                    class="truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
                    testID={`tune-value-${k.path}`}
                  >
                    {tr('review.tuned_from', { agent: shown(k.after, r.step), mine: shown(value(k), r.step) })}
                  </Text>
                </If>
              </View>
              <Slider
                value={value(k)}
                min={r.min}
                max={r.max}
                step={r.step}
                onChange={(v) => set(k, v)}
                label={name}
                size="sm"
                testID={`tune-slider-${k.path}`}
              />
              <NumberField
                value={value(k)}
                min={typed.min}
                max={typed.max}
                step={r.step}
                onChange={(v) => set(k, v)}
                label={name}
                changed={tuned()}
                testID={`tune-field-${k.path}`}
              />
              <View class="h-8 w-8">
                <If when={tuned()}>
                  <IconButton
                    icon="rotate-ccw-clock"
                    label={tr('review.tune_reset')}
                    size="sm"
                    onPress={() => set(k, k.after)}
                    testID={`tune-reset-${k.path}`}
                  />
                </If>
              </View>
            </View>
          );
        })}
      </View>
    </If>
  );
}

/** One element of the change compared, one row of a list card: press it to look at it alone, again to look at the
 * whole step; keep it or take it back. */
function Row(props: { from: string; to: string; title: string; u: Unit; index: number; count: number }) {
  const u = props.u;
  const on = () => focused() === u.id;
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
        label={tr('review.compare_unit', { name: chipText(u) })}
        pressID={`review-unit-${u.id}`}
      />
      <If when={on() && !rejecting()}>
        <Tune u={u} />
      </If>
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

/** The elements already kept or taken back show too (a step of the agent's can touch dozens). */
const settledOpen = scoped(false);

/** At the head of the panel while a compare tab is in front: how the two are looked at, then the change looked at,
 * element by element, and a way on to the next one waiting. What is decided already folds behind a chip, so the
 * elements still waiting (and the one looked at) are at hand. */
export function Comparing() {
  const shown = () => (settledOpen() ? units() : units().filter((u) => pending(u) || u.id === focused()));
  const settled = () => units().filter((u) => !pending(u) && u.id !== focused()).length;
  return (
    <If when={comparing() && target()}>
      <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high px-(--space-3) py-(--space-4)" testID="review-current">
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <Heading text={target()?.title ?? ''} icon="git-compare" />
          </View>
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
        <View class="px-(--space-2)">
          <CompareControls />
        </View>
        <If when={shown().length}>
          <ListCard>
            {shown().map((u, k) => (
              <Row from={target()!.from} to={target()!.to} title={target()!.title} u={u} index={k} count={shown().length} />
            ))}
          </ListCard>
        </If>
        <If when={settled()}>
          <View class="flex-row px-(--space-2)">
            <Chip
              size="sm"
              icon={settledOpen() ? 'chevron-up' : 'chevron-down'}
              label={tr('compare.show_settled', { n: settled() })}
              selected={settledOpen()}
              onPress={() => settledOpen.set(!settledOpen())}
              testID="compare-settled"
            />
          </View>
        </If>
      </View>
    </If>
  );
}
