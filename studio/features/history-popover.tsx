// History, from the preview header: a button beside recent versions that opens the versions over the preview. It opens on
// what is in front (a layer's tab: that element, with a component layer's code; a composition: that composition), so
// what an agent just did to it is looked at before and after and taken back without leaving it, and without restoring
// the rest of the project. Its second tab is every version of the whole project, as the History panel was
// (docs/decisions/studio.md#history-in-the-preview).
import { computed, Scroll, signal, Text, View, windowSize } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint, IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { Icon } from '../ui/icon';
import { info, loadVersions } from '../store';
import { openCompare, queue } from './review';
import { compositionIcon, elementLook } from './labels';
import { commitTitle, versionsIn, when, ProjectVersions, ScopedVersions, scopeInFront, SnapshotButton, type Scope } from './history';
import { scoped } from '../scope';
import { spot } from '../ui/spot';
import { ListCard, ListRow } from '../ui/list';
import { openComparison, resetGrid } from './version-grid';
import { branchChoices, type Branch } from './branch-controls';
import { target } from './diff-status';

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
  const picking = signal<'history' | 'branches' | null>(null);
  const branches = branchChoices();
  const rows = () => branches.rows(scope()?.composition);
  const setOpen = (next: boolean) => {
    if (next === open()) return;
    open.set(next);
    // A TSX tab can open without a timeline refresh, so the button must also load the first list.
    branches.load(next && !scope()?.element ? scope()?.composition : undefined);
    if (next) void loadVersions();
    else picking.set(null);
  };
  const waiting = () => queue().length;
  const scope = () => scopeInFront();
  // nothing in front to list: the whole project's
  const shown = (): Tab => (scope() ? tab() : 'project');
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => setOpen(o)}
      placement="bottom"
      align="end"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={
        <View tooltip={<Hint off={open()}>{tr('history.full')}</Hint>} ref={spot('history-open')}>
          <IconButton
            icon="external-link"
            label={tr('history.full')}
            size="sm"
            variant={open() ? 'tonal' : 'standard'}
            onPress={() => setOpen(!open())}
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
      <View
        class="gap-(--space-2) pt-(--space-3)"
        style={{ width: Math.min(420, windowSize().width - 16), height: Math.min(480, windowSize().height - 72) }}
        testID="history-popup"
      >
        <If
          when={picking() && scope()}
          else={
            <>
              <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
                <Segmented
                  value={shown()}
                  items={[
                    ...(scope() ? [{ value: 'here' as const, label: scopeName(scope()!) }] : []),
                    { value: 'project' as const, label: tr('history.project') },
                  ]}
                  onChange={(v) => tab.set(v)}
                  testID="history-scope"
                />
                <View class="flex-1" />
                <If when={shown() === 'here' && scope() && !scope()?.element && (versionsIn(scope()!)?.length ?? 0) >= 2}>
                  <Button label={tr('tool.diff')} size="sm" icon="layout-grid" variant="tonal" onPress={() => picking.set('history')} testID="grid-pick" />
                </If>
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
              <If when={shown() === 'here' && !scope()?.element && rows().length >= 2}>
                <View class="px-(--space-4)">
                  <Button
                    label={tr('compare.branches') + ' · ' + rows().length}
                    size="sm"
                    icon="split"
                    variant="tonal"
                    onPress={() => picking.set('branches')}
                    testID="branch-pick"
                  />
                </View>
              </If>
              <If when={shown() === 'here' && scope()} else={<ProjectVersions />}>
                <ScopedVersions scope={scope()!} />
              </If>
            </>
          }
        >
          <VersionPicker
            scope={scope()!}
            branches={picking() === 'branches' ? rows() : undefined}
            cancel={() => picking.set(null)}
            close={() => setOpen(false)}
          />
        </If>
      </View>
    </Popover>
  );
}

function VersionPicker(props: { scope: NonNullable<Scope>; branches?: Branch[]; cancel: () => void; close: () => void }) {
  const mode = props.branches ? 'branch' : 'grid';
  type Pick = { id: string; title: string; branch?: string };
  // A comparison opened by an agent can contain several compositions at the same version.
  const selected = signal<Pick[]>(props.branches ? [] : (target()?.grid?.filter((x) => !x.composition) ?? []));
  const list = computed(
    () =>
      props.branches?.map(({ branch, head }) => ({ item: { branch, id: head, title: branch }, detail: head.slice(0, 8) })) ??
      (versionsIn(props.scope) ?? []).map((c) => ({ item: { id: c.id, title: commitTitle(c) }, detail: when(c.at) })),
  );
  // Distinct branches can share a head when two edits happen to be the same.
  const index = (item: Pick) => selected().findIndex((x) => x.id === item.id && x.branch === item.branch);
  const toggle = (item: Pick) => {
    const i = index(item);
    if (i >= 0) selected.set(selected().filter((_, k) => k !== i));
    else if (selected().length < 4) selected.set([...selected(), item]);
  };
  const show = () => {
    const grid = selected();
    if (grid.length < 2) return;
    if (props.branches) {
      openComparison(grid.map(({ id, branch, title }) => ({ composition: props.scope.composition, branch, version: id, title })));
      props.close();
      return;
    }
    resetGrid();
    openCompare({ grid, from: grid[0]!.id, to: grid.at(-1)!.id, composition: props.scope.composition, title: tr('tool.diff') });
    props.close();
  };
  return (
    <>
      <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
        <Text class="min-w-0 flex-1 truncate text-(length:--type-label-large) font-medium text-foreground">
          {props.branches ? tr('compare.branch_choose') : tr('compare.choose')}
        </Text>
        <IconButton icon="x" size="sm" label={tr('common.cancel')} onPress={props.cancel} testID="grid-cancel" />
      </View>
      <Scroll class="flex-1" contentClass="px-(--space-4)" testID="grid-list">
        <ListCard>
          {list().map(({ item, detail }, i) => (
            <ListRow
              index={i}
              count={list().length}
              headline={item.title}
              supporting={detail}
              mark={<Text class="text-(length:--type-label-large) font-medium text-on-secondary-container">{'ABCD'[index(item)] ?? '·'}</Text>}
              fill="highest"
              dim={selected().length === 4 && index(item) < 0}
              selected={index(item) >= 0}
              onPress={() => toggle(item)}
              pressID={`${mode}-pick-${i}`}
            />
          ))}
        </ListCard>
      </Scroll>
      <View class="px-(--space-4) pb-(--space-3)">
        <Button
          label={`${tr('tool.diff')} · ${selected().length}/4`}
          size="md"
          icon="layout-grid"
          disabled={selected().length < 2}
          onPress={show}
          testID={`${mode}-open`}
        />
      </View>
    </>
  );
}
