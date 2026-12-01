// What agents changed, as it happens: a stack of cards over the preview, one per batch no one has looked at yet (a
// reply in a conversation here, or an agent outside over MCP or the CLI, which has no conversation here to show it).
// A card opens the batch before and after in a compare tab, where each verdict moves on to the next element waiting;
// or it lets the whole batch stand. Setting a card aside only hides it here: the batch still waits in the history.
import { computed, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import type { Batch } from '../api';
import { accept, batches, loadPending, openCompare, sourceOf, unitName } from './review';
import { when } from './history';
import { t as tr } from 'nsh/i18n';

const SHOWN = 3;
const aside = signal<string[]>([]);
/** The stack shows the newest card only, so it hides little of the frame; opened, up to three. */
const opened = signal(false);
const keyOf = (b: Batch) => `${b.from}..${b.to}`;
const shown = computed(() => batches().filter((b) => b.pending.length && !aside().includes(keyOf(b))));

/** What a batch did, by the elements still waiting: "logo, url and 2 more". */
function what(b: Batch) {
  const names = [...new Set(b.pending.map(unitName))];
  const two = names.slice(0, 2).join(tr('inbox.and'));
  return names.length > 2 ? tr('inbox.and_more', { names: two, n: names.length }) : two;
}

export function openBatch(b: Batch) {
  openCompare({ from: b.from, to: b.to, title: sourceOf(b), unit: b.pending[0] });
}

function Card(props: { b: Batch }) {
  const b = props.b;
  return (
    <View class="w-72 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high px-(--space-3) py-(--space-2) shadow-lg" testID={`inbox-${b.to}`}>
      <View class="flex-row items-center gap-(--space-2)">
        <View class="h-6 w-6 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="bot" size={16} tone="on-primary-container" />
        </View>
        <Text class="flex-1 truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
          {`${sourceOf(b)} · ${when(b.at)}`}
        </Text>
        <IconButton icon="x" label={tr('inbox.aside')} size="sm" onPress={() => aside.set([...aside(), keyOf(b)])} testID={`inbox-aside-${b.to}`} />
      </View>
      <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
        {tr('inbox.changed', { what: what(b), n: b.pending.length })}
      </Text>
      <View class="flex-row items-center justify-end gap-(--space-2)">
        <If when={b.pending.length > 1}>
          <Button
            label={tr('review.accept_all')}
            icon="check-check"
            variant="text"
            size="sm"
            onPress={() => void accept(b.from, b.to, b.pending)}
            testID={`inbox-accept-${b.to}`}
          />
        </If>
        <Button label={tr('inbox.open')} icon="git-compare" variant="tonal" size="sm" onPress={() => openBatch(b)} testID={`inbox-open-${b.to}`} />
      </View>
    </View>
  );
}

/** Over the preview's top right corner: the newest batches waiting, the rest counted. */
export function Inbox() {
  void loadPending();
  return (
    <If when={shown().length}>
      <View class="absolute right-(--space-3) top-(--space-3) items-end gap-(--space-2)" testID="inbox">
        {shown()
          .slice(0, opened() ? SHOWN : 1)
          .map((b) => (
            <Card b={b} />
          ))}
        <If when={shown().length > 1}>
          <Press
            onPress={() => opened.set(!opened())}
            accessibilityLabel={opened() ? tr('inbox.collapse') : tr('inbox.expand')}
            class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high px-(--space-3) py-(--space-1) shadow-lg hover:bg-accent"
            testID="inbox-more"
          >
            <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-foreground">
              {opened() ? tr('inbox.collapse') : tr('inbox.more', { n: shown().length - 1 })}
            </Text>
            <Icon name={opened() ? 'chevron-up' : 'chevron-down'} size={16} tone="muted-foreground" />
          </Press>
        </If>
        <If when={opened() && shown().length > SHOWN}>
          <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
            {tr('inbox.in_history', { n: shown().length - SHOWN })}
          </Text>
        </If>
      </View>
    </If>
  );
}
