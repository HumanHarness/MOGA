import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, scoped, scopedComputed } from '../scope';
import { composition, selection, refresh, tell } from '../store';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { rows, rowsOf } from './timeline-rows';
import { inColumn } from './tsx-props-switch';
import { liveWidth } from './tab-layout';

const collapsed = scoped<ReadonlySet<string>>(new Set());
const trackKey = (id: string) => JSON.stringify([composition(), id]);
export const isCollapsed = (id: string) => collapsed().has(trackKey(id));
const trackPick = scoped<string | null>(null);
export const pickedTrack = scopedComputed(() => {
  if (selection() || rowsOf() !== composition() || rows()?.layout !== 'tracks') return;
  return rows()?.rows.find((r) => trackPick() === trackKey(r.id));
});
function fold(id: string) {
  const next = new Set(collapsed());
  if (!next.delete(trackKey(id))) next.add(trackKey(id));
  collapsed.set(next);
}
export function TrackHeader(props: { id: string; title: string; count: number }) {
  const picked = () => pickedTrack()?.id === props.id;
  const folded = () => isCollapsed(props.id);
  function choose() {
    const clear = picked();
    selection.set(null);
    trackPick.set(clear ? null : trackKey(props.id));
  }
  return (
    <View class="gap-(--space-1)">
      <View class={`h-8 flex-row items-center rounded-(--radius-full) pr-(--space-2) ${picked() ? 'bg-secondary-container' : 'hover:bg-accent'}`}>
        <IconButton
          size="sm"
          icon={folded() ? 'chevron-right' : 'chevron-down'}
          label={props.title}
          onPress={() => fold(props.id)}
          testID={'track-fold-' + props.id}
        />
        <Press
          onPress={choose}
          accessibilityLabel={props.title}
          class="h-8 min-w-0 flex-1 flex-row items-center gap-(--space-1)"
          testID={'track-select-' + props.id}
        >
          <Text class="flex-1 truncate font-medium tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground">
            {props.title}
          </Text>
          <View class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high px-(--space-2) py-(--space-1)">
            <If when={liveWidth() >= 180}>
              <Icon name="layers" size={14} tone="muted-foreground" />
            </If>
            <Text class="tabular-nums text-muted-foreground text-(length:--type-label-small) leading-(--type-label-small-line)">{props.count}</Text>
          </View>
        </Press>
      </View>
      <If when={picked() && inColumn() === 'inline'}>
        <TrackSettings />
      </If>
    </View>
  );
}
export function TrackSettings() {
  function set(k: 'off' | 'muted' | 'locked' | 'solo' | 'sync') {
    const r = pickedTrack(),
      w = here(),
      base = rows()?.version;
    if (!r) return;
    void rpc('set_track', { composition: composition(), tracks: [r.id], ...(base ? { base } : {}), [k]: k === 'sync' ? r.sync === false : !r[k] }, w).then(
      () => w.run(refresh),
      (e: Error) => w.run(() => tell(e.message)),
    );
  }
  return (
    <If when={pickedTrack()}>
      {(r) => (
        <View class="flex-row flex-wrap items-center" testID="preview-track-settings">
          <IconButton
            size="sm"
            icon={r().off ? 'eye-off' : 'eye'}
            label={r().off ? tr('timeline.switch_show') : tr('timeline.switch_hide')}
            selected={!!r().off}
            onPress={() => set('off')}
          />
          <IconButton size="sm" icon="circle-dot" label={tr('timeline.switch_solo')} selected={!!r().solo} onPress={() => set('solo')} />
          <IconButton
            size="sm"
            icon="lock"
            label={r().locked ? tr('timeline.switch_unlock') : tr('timeline.switch_lock')}
            selected={!!r().locked}
            onPress={() => set('locked')}
          />
          <IconButton
            size="sm"
            icon={r().muted ? 'volume-x' : 'volume-2'}
            label={r().muted ? tr('timeline.switch_unmute') : tr('timeline.switch_mute')}
            selected={!!r().muted}
            onPress={() => set('muted')}
          />
          <IconButton
            size="sm"
            icon={r().sync === false ? 'unlink' : 'link'}
            label={r().sync === false ? tr('timeline.switch_sync') : tr('timeline.switch_unsync')}
            selected={r().sync !== false}
            onPress={() => set('sync')}
          />
        </View>
      )}
    </If>
  );
}
