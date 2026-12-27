// While a tab's compare mode looks at an agent's turn (or any run of versions), the agent's edits one by one, in the tab
// column over the elements: the whole turn first, then each edit by its full message as the history records it,
// wrapped (when it was made is its hint). A press opens that edit alone before and after, in the same tab (or the tab of
// the composition it changed), the list staying (the turn travels with the compare: review.tsx CompareTarget.turn), so
// the person steps through what the agent did as a reviewer steps through commits. The edits and the elements are two
// parts of the column with a handle between them that sets how tall the edits are; each scrolls by itself. The chat
// keeps only a line that opens it (review.tsx TurnChanges).
import { computed, Scroll, signal, Text, View, type JSX } from 'nsh';
import { Button as Press, ResizablePanel, ResizablePanelGroup } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { V_HANDLE } from '../ui/panel';
import type { Commit } from '../api';
import { versions } from '../store';
import { iconsOnly } from './tab-layout';
import { target } from './diff-status';
import { commitTitle, shownIn, when } from './history';
import { openCompare } from './review';

/** How tall the edits are, as the person last dragged it (this session). */
const EDITS_H = 168;
const editsHeight = signal(EDITS_H);
/** Each part keeps at least this much. */
const PART_MIN = 72;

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

/** Compare mode's turn and its edits: none outside compare mode, or for a turn of a single edit. */
function turnEdits() {
  const t = target();
  // A comparison can span unrelated branches. Its first and last pictures do not delimit an agent's turn.
  const turn = t?.turn ?? (t && !t.grid ? { from: t.from, to: t.to, title: t.title } : null);
  const edits = turn ? editsIn(versions(), turn.from, turn.to) : [];
  return { t, turn, edits: edits.length > 1 ? edits : [] };
}

/** The tab column's lower part: the edits over the elements, with a handle between, when the tab looks at a turn of
 * several edits; else the elements alone. */
export function WithEdits(props: { children: JSX.Element }) {
  const has = computed(() => turnEdits().edits.length > 0 && !iconsOnly());
  return (
    <If when={has()} else={props.children}>
      <ResizablePanelGroup
        axis="vertical"
        class="flex-1"
        handleClass={V_HANDLE}
        handleAccessibilityLabel={tr('compare.edits_resize')}
        onResize={(e) => e.sizes[0] !== undefined && editsHeight.set(e.sizes[0])}
      >
        <ResizablePanel size={editsHeight()} minSize={PART_MIN} fixed class="flex">
          <CompareEdits />
        </ResizablePanel>
        <ResizablePanel minSize={PART_MIN} class="flex">
          {props.children}
        </ResizablePanel>
      </ResizablePanelGroup>
    </If>
  );
}

function CompareEdits() {
  const now = computed(turnEdits);
  /** The edit the tab shows now; null for the whole turn. */
  const shown = computed(() => {
    const { t, turn } = now();
    return t && turn && (t.from !== turn.from || t.to !== turn.to) ? t.to : null;
  });
  const whole = () => {
    const r = now().turn!;
    openCompare({ from: r.from, to: r.to, title: r.title, turn: r });
  };
  const one = (c: Commit) => c.parent && openCompare({ from: c.parent, to: c.id, title: commitTitle(c), composition: shownIn(c), turn: now().turn! });
  return (
    <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="compare-edits">
      <EditRow label={tr('compare.edits_all')} on={!shown()} onPress={whole} testID="compare-edit-all" />
      {/* by its id, so a row stays the same view when the history loads again or another row is picked: made
          again, it lost the press that was on it */}
      <Each of={now().edits} key={(c) => c.id}>
        {(c, k) => (
          <EditRow
            label={commitTitle(c())}
            n={k() + 1}
            hint={when(c().at)}
            on={shown() === c().id}
            onPress={() => one(c())}
            testID={`compare-edit-${k() + 1}`}
          />
        )}
      </Each>
    </Scroll>
  );
}

/** One row: a numbered step (or the whole turn) and its message in full, wrapped. */
function EditRow(props: { label: string; n?: number; hint?: string; on: boolean; onPress: () => void; testID: string }) {
  return (
    <Press
      onPress={props.onPress}
      selected={props.on}
      accessibilityLabel={props.label}
      tooltip={props.hint ? <Hint>{props.hint}</Hint> : undefined}
      class={`flex-row items-start gap-(--space-2) rounded-(--radius-sm) px-(--space-3) py-(--space-1) ${props.on ? 'bg-secondary-container' : 'hover:bg-surface-container-high'}`}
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
        class={`min-w-0 flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) ${props.on ? 'font-medium text-on-secondary-container' : 'text-foreground'}`}
      >
        {props.label}
      </Text>
    </Press>
  );
}
