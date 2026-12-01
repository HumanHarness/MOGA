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

const SHOWN = 3;
const aside = signal<string[]>([]);
/** The stack shows the newest card only, so it hides little of the frame; opened, up to three. */
const opened = signal(false);
const keyOf = (b: Batch) => `${b.from}..${b.to}`;
const shown = computed(() => batches().filter((b) => b.pending.length && !aside().includes(keyOf(b))));

/** What a batch did, by the elements still waiting: logo、url 等 4 个. */
function what(b: Batch) {
  const names = [...new Set(b.pending.map(unitName))];
  return `${names.slice(0, 2).join('、')}${names.length > 2 ? ` 等 ${names.length} 个` : ''}`;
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
        <IconButton icon="x" label="先放一边" size="sm" onPress={() => aside.set([...aside(), keyOf(b)])} testID={`inbox-aside-${b.to}`} />
      </View>
      <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
        {`改了 ${what(b)}，${b.pending.length} 处待看`}
      </Text>
      <View class="flex-row items-center justify-end gap-(--space-2)">
        <If when={b.pending.length > 1}>
          <Button
            label="全部同意"
            icon="check-check"
            variant="text"
            size="sm"
            onPress={() => void accept(b.from, b.to, b.pending)}
            testID={`inbox-accept-${b.to}`}
          />
        </If>
        <Button label="看前后" icon="git-compare" variant="tonal" size="sm" onPress={() => openBatch(b)} testID={`inbox-open-${b.to}`} />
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
            accessibilityLabel={opened() ? '收起' : '展开其余的'}
            class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high px-(--space-3) py-(--space-1) shadow-lg hover:bg-accent"
            testID="inbox-more"
          >
            <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-foreground">
              {opened() ? '收起' : `还有 ${shown().length - 1} 批待看`}
            </Text>
            <Icon name={opened() ? 'chevron-right' : 'chevron-down'} size={16} tone="muted-foreground" />
          </Press>
        </If>
        <If when={opened() && shown().length > SHOWN}>
          <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
            {`另有 ${shown().length - SHOWN} 批在历史里`}
          </Text>
        </If>
      </View>
    </If>
  );
}
