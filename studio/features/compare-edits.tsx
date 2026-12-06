// In a compare tab that looks at an agent's turn (or any run of versions), the agent's edits one by one, in the tab
// column over the elements: the whole turn first, then each edit by the words the history gives it. A press opens that
// edit alone before and after in the same compare tab, the list staying (its turn travels with the tab: review.tsx
// CompareTarget.turn), so the person steps through what the agent did as a reviewer steps through commits. The chat
// keeps only a line that opens it (review.tsx TurnChanges).
//
// PROTOTYPE: three ways to show the list, picked by `moga.proto.edits` in this device's storage (steps, stepper,
// grouped), for the person to choose one; the others go once they have.
import { computed, Storage, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { Chip } from '../ui/chip';
import { onScope, scoped } from '../scope';
import { versions } from '../store';
import type { Commit } from '../api';
import { iconsOnly } from './tab-layout';
import { target } from './diff-status';
import { commitTitle, shownIn, when } from './history';
import { changes, keyOf, loadChanges, openCompare, rollback, unitIcon, unitName } from './review';

type Look = 'steps' | 'stepper' | 'grouped';
const LOOKS: Look[] = ['steps', 'stepper', 'grouped'];
const look = scoped<Look>('steps');
onScope((w) => void Storage.getItem('moga.proto.edits').then((v) => LOOKS.includes(v as Look) && look.of(w).set(v as Look)));

/** The agent's versions from just after `from` up to `to`, oldest first (versions are newest first). */
export function editsIn(all: readonly Commit[], from: string, to: string): Commit[] {
  const a = all.findIndex((c) => c.id === to);
  const b = all.findIndex((c) => c.id === from);
  if (a < 0) return [];
  return all
    .slice(a, b < 0 ? undefined : b)
    .filter((c) => c.author.kind === 'agent')
    .reverse();
}

export function CompareEdits() {
  const t = computed(() => target());
  const turn = computed(() => t()?.turn ?? (t() ? { from: t()!.from, to: t()!.to, title: t()!.title } : null));
  const edits = computed(() => (turn() ? editsIn(versions(), turn()!.from, turn()!.to) : []));
  /** The edit the tab shows now; null for the whole turn. */
  const shown = computed(() => (t() && turn() && (t()!.from !== turn()!.from || t()!.to !== turn()!.to) ? t()!.to : null));
  const whole = () => {
    const r = turn()!;
    openCompare({ from: r.from, to: r.to, title: r.title, turn: r });
  };
  const one = (c: Commit) => c.parent && openCompare({ from: c.parent, to: c.id, title: commitTitle(c), composition: shownIn(c), turn: turn()! });
  return (
    <If when={edits().length > 1 && !iconsOnly()}>
      <View class="gap-(--space-1)" testID="compare-edits">
        <Text class="pl-(--space-3) tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
          {tr('compare.edits', { n: edits().length })}
        </Text>
        {look() === 'stepper' ? (
          <Stepper edits={edits()} shown={shown()} whole={whole} one={one} />
        ) : (
          <View class="gap-(--space-1)">
            <EditRow label={tr('compare.edits_all')} icon="git-compare" on={!shown()} onPress={whole} testID="compare-edit-all" />
            {edits().map((c, k) => (
              <View class="gap-(--space-1)">
                <EditRow label={commitTitle(c)} n={k + 1} at={when(c.at)} on={shown() === c.id} onPress={() => one(c)} testID={`compare-edit-${k + 1}`} />
                <If when={look() === 'grouped' && shown() === c.id}>
                  <Units c={c} />
                </If>
              </View>
            ))}
          </View>
        )}
      </View>
    </If>
  );
}

/** One row: a numbered step (or the whole turn), its words, and when. */
function EditRow(props: { label: string; n?: number; icon?: 'git-compare'; at?: string; on: boolean; onPress: () => void; testID: string }) {
  return (
    <Press
      onPress={props.onPress}
      selected={props.on}
      accessibilityLabel={props.label}
      class={`flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) py-(--space-1) ${props.on ? 'bg-secondary-container' : 'hover:bg-surface-container-high'}`}
      testID={props.testID}
    >
      <View class={`h-5 w-5 shrink-0 items-center justify-center rounded-(--radius-full) ${props.on ? 'bg-primary' : 'bg-surface-container-highest'}`}>
        {props.n ? (
          <Text
            class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${props.on ? 'text-primary-foreground' : 'text-muted-foreground'}`}
          >
            {String(props.n)}
          </Text>
        ) : (
          <Icon name="git-compare" size={14} tone={props.on ? 'primary-foreground' : 'muted-foreground'} />
        )}
      </View>
      <Text
        class={`min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) ${props.on ? 'font-medium text-on-secondary-container' : 'text-foreground'}`}
      >
        {props.label}
      </Text>
      {props.at ? (
        <Text class="shrink-0 tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{props.at}</Text>
      ) : null}
    </Press>
  );
}

/** Prototype B: the steps as numbered dots in a row (the whole turn first), the one shown said in words under them. */
function Stepper(props: { edits: Commit[]; shown: string | null; whole: () => void; one: (c: Commit) => void }) {
  const now = () => props.edits.find((c) => c.id === props.shown);
  const dot = (on: boolean) =>
    `h-7 min-w-7 items-center justify-center rounded-(--radius-full) px-(--space-2) ${on ? 'bg-primary' : 'bg-surface-container-highest'}`;
  const ink = (on: boolean) =>
    `tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${on ? 'text-primary-foreground' : 'text-muted-foreground'}`;
  return (
    <View class="gap-(--space-2) px-(--space-3)">
      <View class="flex-row flex-wrap items-center gap-(--space-1)">
        <Press onPress={props.whole} selected={!props.shown} accessibilityLabel={tr('compare.edits_all')} class={dot(!props.shown)} testID="compare-edit-all">
          <Text class={ink(!props.shown)}>{tr('compare.edits_all_short')}</Text>
        </Press>
        {props.edits.map((c, k) => (
          <Press
            onPress={() => props.one(c)}
            selected={props.shown === c.id}
            accessibilityLabel={commitTitle(c)}
            class={dot(props.shown === c.id)}
            testID={`compare-edit-${k + 1}`}
          >
            <Text class={ink(props.shown === c.id)}>{String(k + 1)}</Text>
          </Press>
        ))}
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
        {now() ? commitTitle(now()!) : tr('compare.edits_all')}
      </Text>
    </View>
  );
}

/** Prototype C: under the edit shown, the elements it changed, as chips (its change list, loaded once); ✕ takes one
 * back alone, everything else the edit did staying, as the chat's list of elements did. */
function Units(props: { c: Commit }) {
  const c = props.c;
  const key = keyOf(c.parent!, c.id);
  if (!changes()[key]) void loadChanges(c.parent!, c.id);
  const units = computed(() => changes()[key]?.units ?? []);
  return (
    <View class="flex-row flex-wrap gap-(--space-1) pl-(--space-9)" testID="compare-edit-units">
      {units().map((u) => (
        <Chip
          size="sm"
          label={unitName(u)}
          icon={unitIcon(u)}
          gone={u.now === 'before'}
          onRemove={u.now === 'before' ? undefined : () => void rollback(c.parent!, c.id, [u])}
          testID={`compare-edit-unit-${u.id}`}
        />
      ))}
    </View>
  );
}
