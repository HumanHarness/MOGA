import { cleanup, effect, Scroll, signal, Text, untracked, View, windowSize, type ScrollRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc, type Commit } from '../api';
import { here } from '../scope';
import { versions } from '../store';
import { Button, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { commitTitle, lookAt, scopeInFront, when } from './history';
import { HistoryButton } from './history-popover';

const RECENT = 3;
const PAGE = 30;
const ROW = 32;

/** A cursor is the last version shown, so changes arriving during scrolling don't shift older pages. */
export function PreviewHistory(props: { close: () => void }) {
  const win = here();
  const expanded = signal(false);
  const visible = signal(true);
  const query = signal('');
  const items = signal<Commit[]>([]);
  const loading = signal(false);
  const failed = signal(false);
  const more = signal(false);
  const height = () => ROW * (expanded() ? Math.max(4, Math.min(6, Math.floor((windowSize().height - 340) / ROW))) : RECENT);
  let list: ScrollRef | undefined;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const top = () => list?.scrollTo({ y: 0, animated: false });

  async function fetchPage() {
    if (loading()) return;
    const request = generation;
    const previous = items();
    failed.set(false);
    loading.set(true);
    try {
      const rows = await rpc(
        'history',
        {
          ...scopeInFront(),
          before: previous.at(-1)?.id,
          query: query().trim() || undefined,
          limit: PAGE + 1,
        },
        win,
      );
      if (request !== generation) return;
      more.set(rows.length > PAGE);
      items.set([...previous, ...rows.slice(0, PAGE)]);
    } catch {
      if (request === generation) failed.set(true);
    } finally {
      if (request === generation) loading.set(false);
    }
  }
  const refresh = () => {
    generation++;
    loading.set(false);
    items.set([]);
    more.set(false);
    top();
    void fetchPage();
  };
  let last = '';
  effect(() => {
    const scope = scopeInFront();
    const key = [scope?.composition, scope?.element, versions()[0]?.id].join('/');
    const text = query();
    if (last === key + '\n' + text) return;
    last = key + '\n' + text;
    untracked(() => {
      clearTimeout(timer);
      generation++;
      if (text) {
        loading.set(true);
        timer = setTimeout(() => win.run(refresh), 200);
      } else refresh();
    });
  });
  cleanup(() => {
    generation++;
    clearTimeout(timer);
  });
  function toggle() {
    expanded.set(!expanded());
    top();
    if (!expanded()) query.set('');
  }
  const shown = () => (expanded() ? items() : items().slice(0, RECENT));
  return (
    <View class="gap-(--space-2)" style={{ width: Math.min(300, windowSize().width - 40) }} testID="preview-history">
      <View class="h-px bg-muted" />
      <View class="flex-row items-center gap-(--space-2)">
        <Press
          class="flex-1 h-8 flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) hover:bg-accent"
          testID="history-toggle"
          accessibilityLabel={tr('panel.history')}
          onPress={() => visible.set(!visible())}
        >
          <Icon name="rotate-ccw-clock" size={16} tone="foreground" />
          <Text class="flex-1 text-(length:--type-body-medium) font-medium text-foreground">{tr('panel.history')}</Text>
          <Icon name={visible() ? 'chevron-up' : 'chevron-down'} size={16} tone="muted-foreground" />
        </Press>
        <HistoryButton />
      </View>
      <If when={visible()}>
        <Scroll
          ref={(r) => (list = r)}
          style={{ height: Math.min(height(), Math.max(1, shown().length) * ROW) }}
          testID="history-recent"
          onScroll={(e) => {
            if (expanded() && more() && !failed() && e.offset.y + height() >= (items().length - RECENT) * ROW) void fetchPage();
          }}
        >
          {shown().map((c) => (
            <Press
              class="h-8 shrink-0 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) hover:bg-accent"
              testID={`history-version-${c.id}`}
              accessibilityLabel={commitTitle(c)}
              disabled={!c.parent || c.op === 'start'}
              onPress={() => {
                props.close();
                lookAt(c);
              }}
            >
              <Text class="flex-1 min-w-0 truncate text-(length:--type-body-small) text-foreground">{commitTitle(c)}</Text>
              <Text class="text-(length:--type-label-small) tabular-nums text-muted-foreground">{when(c.at)}</Text>
            </Press>
          ))}
          <If when={!items().length && !failed()}>
            <Text class="text-(length:--type-body-small) text-muted-foreground">{tr(loading() ? 'common.loading' : 'history.none')}</Text>
          </If>
        </Scroll>
        <If when={failed()}>
          <Button size="sm" variant="text" label={tr('preview.retry')} onPress={() => void fetchPage()} />
        </If>
        <If
          when={expanded()}
          else={
            <If when={more() || items().length > RECENT}>
              <Button size="sm" variant="text" label={tr('history.expand')} icon="chevron-down" onPress={toggle} testID="history-expand" />
            </If>
          }
        >
          <View class="flex-row items-center gap-(--space-2)">
            <View class="min-w-0 flex-1">
              <TextField label={tr('history.filter')} placeholder={tr('history.filter')} value={query()} onChange={query.set} testID="history-filter" />
            </View>
            <IconButton size="sm" label={tr('history.top')} icon="arrow-up" onPress={top} testID="history-top" />
            <Button size="sm" variant="text" label={tr('history.collapse')} onPress={toggle} testID="history-collapse" />
          </View>
        </If>
      </If>
    </View>
  );
}
