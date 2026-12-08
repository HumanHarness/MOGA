// History, from the preview header: a button by the code button that opens the versions over the preview. It opens on
// what is in front (a layer's tab: that element, with a component layer's code; a composition: that composition), so
// what an agent just did to it is looked at before and after and taken back without leaving it, and without restoring
// the rest of the project. Its second tab is every version of the whole project, as the History panel was
// (docs/decisions/studio.md#history-in-the-preview).
import { signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { Icon } from '../ui/icon';
import { info, loadVersions } from '../store';
import { queue } from './review';
import { compositionIcon, elementLook } from './labels';
import { ProjectVersions, ScopedVersions, scopeInFront, SnapshotButton, type Scope } from './history';
import { scoped } from '../scope';
import { spot } from '../ui/spot';

type Tab = 'here' | 'project';
/** The tab the popover was left on: the element or composition in front, or the whole project. */
const tab = scoped<Tab>('here');
/** What the first tab is called: the element's id, or the composition's title. */
function scopeName(s: NonNullable<Scope>) {
  return s.element ?? (info()?.compositions.find((x) => x.name === s.composition)?.title || s.composition);
}

/** The preview header's history button: the count of agent changes still waiting on it, and the versions under it. */
export function HistoryButton() {
  const open = signal(false);
  const waiting = () => queue().length;
  const scope = () => scopeInFront();
  // nothing in front to list: the whole project's
  const shown = (): Tab => (scope() ? tab() : 'project');
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        if (o) void loadVersions();
      }}
      placement="bottom"
      align="end"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={
        <View tooltip={<Hint off={open()}>{tr('panel.history')}</Hint>} ref={spot('history-open')}>
          <IconButton
            icon="rotate-ccw-clock"
            label={tr('panel.history')}
            size="sm"
            variant={open() ? 'tonal' : 'standard'}
            onPress={() => open.set(!open())}
            testID="history-open"
          />
          <If when={waiting()}>
            {/* what agents changed that no one has looked at yet */}
            <View
              class="absolute right-(--space-0) top-(--space-0) h-4 min-w-4 items-center justify-center rounded-(--radius-full) bg-primary px-(--space-1)"
              style={{ pointerEvents: 'none' }}
              testID="history-waiting"
            >
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums text-primary-foreground">
                {String(Math.min(waiting(), 99))}
              </Text>
            </View>
          </If>
        </View>
      }
    >
      <View class="gap-(--space-2) pt-(--space-3)" style={{ width: 420, height: 480 }} testID="history-popup">
        <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
          <Segmented
            value={shown()}
            items={[...(scope() ? [{ value: 'here' as const, label: scopeName(scope()!) }] : []), { value: 'project' as const, label: tr('history.project') }]}
            onChange={(v) => tab.set(v)}
            testID="history-scope"
          />
          <View class="flex-1" />
          <If when={shown() === 'project'}>
            <SnapshotButton />
          </If>
        </View>
        <If when={shown() === 'here' && scope()}>
          <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
            <Icon
              name={scope()!.element ? elementLook(scope()!.element!, scope()!.composition).icon : compositionIcon(scope()!.composition)}
              size={14}
              tone="muted-foreground"
            />
            <Text
              class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
              testID="history-here-what"
            >
              {scope()!.element ? tr('history.here_element') : tr('history.here_composition')}
            </Text>
          </View>
        </If>
        <If when={shown() === 'here' && scope()} else={<ProjectVersions />}>
          <ScopedVersions scope={scope()!} />
        </If>
      </View>
    </Popover>
  );
}
