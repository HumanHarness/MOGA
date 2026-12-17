import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { ElementTiming } from './element-timing';
import { signal, Text, View } from 'nsh';
import { Branch, TREE_SELECTION } from './preview-branch';
import { Row } from './tsx-tree-row';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, scoped, scopedComputed } from '../scope';
import { composition, selection, refresh, tell } from '../store';
import { IconButton } from '../ui/button';
import { rows, rowsOf } from './timeline-rows';
import { liveWidth } from './tab-layout';
import { errorWords } from './error-words';

type Section = 'fold' | 'settings' | 'animated' | 'element-animated';
const toggles = scoped<ReadonlySet<string>>(new Set());
const trackKey = (id: string, section?: Section) => JSON.stringify([composition(), id, section]);
const active = (id: string, section: Section) => toggles().has(trackKey(id, section));
export const isCollapsed = (id: string) => active(id, 'fold');
export const animatedTrack = (id: string) => active(id, 'animated');
// A virtualized element can leave the viewport while its properties stay open.
export const animatedElement = (id: string) => active(id, 'element-animated');
export const toggleAnimatedElement = (id: string) => toggle(id, 'element-animated');
const trackPick = scoped<string | null>(null);
const pickedTrack = scopedComputed(() => {
  if (selection() || rowsOf() !== composition() || rows()?.layout !== 'tracks') return;
  return rows()?.rows.find((r) => trackPick() === trackKey(r.id));
});
function toggle(id: string, section: Section) {
  const next = new Set(toggles());
  if (!next.delete(trackKey(id, section))) next.add(trackKey(id, section));
  toggles.set(next);
}
export function toggleAnimated(id: string) {
  toggle(id, 'animated');
}
export function TrackHeader(props: { id: string; title: string; name?: string; count: number; keys: number; more: boolean }) {
  const settings = () => active(props.id, 'settings');
  const folded = () => isCollapsed(props.id);
  const reveal = () => {
    if (folded()) toggle(props.id, 'fold');
  };
  return (
    <View>
      <Row
        testID={'track-select-' + props.id}
        ids={{ fold: 'track-fold-' + props.id, keys: 'track-keys-' + props.id, properties: 'track-adjust-' + props.id }}
        icon="track-row"
        title={props.name || props.title}
        hint={(props.name || props.title) + ' · ' + tr('preview.elements', { n: props.count })}
        depth={0}
        open={!folded()}
        fold={() => toggle(props.id, 'fold')}
        picked={pickedTrack()?.id === props.id}
        onPress={() => {
          reveal();
          selection.set(null);
          trackPick.set(trackKey(props.id));
        }}
        count={liveWidth() >= (props.keys ? 220 : 200) ? props.count : undefined}
        countIcon="layers"
        keys={props.keys}
        only={animatedTrack(props.id)}
        onKeys={() => {
          reveal();
          toggleAnimated(props.id);
        }}
        properties={settings()}
        toggleProperties={() => toggle(props.id, 'settings')}
      />
      <If when={settings()}>
        <Branch last={!props.more}>
          <View class="ml-(--space-8) py-(--space-2)">
            <TrackSettings id={props.id} />
          </View>
        </Branch>
      </If>
    </View>
  );
}
function TrackSettings(props: { id: string }) {
  const row = () => (rowsOf() === composition() ? rows()?.rows.find((r) => r.id === props.id) : undefined);
  function set(k: 'off' | 'muted' | 'locked' | 'solo' | 'sync') {
    const r = row(),
      w = here(),
      base = rows()?.version;
    if (!r) return;
    void rpc('set_track', { composition: composition(), tracks: [r.id], ...(base ? { base } : {}), [k]: k === 'sync' ? r.sync === false : !r[k] }, w).then(
      () => w.run(refresh),
      (e: Error) => w.run(() => tell(errorWords(e))),
    );
  }
  return (
    <If when={row()}>
      {(r) => (
        <View class="flex-row flex-wrap items-center" testID={'preview-track-settings-' + props.id}>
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

export function TrackTime(props: { id: string; name: string; start: number; end: number; sound?: boolean; last: boolean; time: string; onSeek: () => void }) {
  const timing = signal(false);
  return (
    <Branch nested last={props.last}>
      <View class="ml-(--space-8)">
        <View class="h-10 flex-row items-center px-(--space-2)">
          <Press
            class={'min-w-0 flex-1 h-8 flex-row items-center gap-(--space-1) hover:bg-accent ' + TREE_SELECTION}
            accessibilityLabel={props.time}
            onPress={() => timing.set(!timing())}
            testID={'element-time-' + props.id}
          >
            <Icon name="clock" size={14} tone="muted-foreground" />
            <Text class="flex-1 truncate tabular-nums text-muted-foreground text-(length:--type-body-small)">{props.time}</Text>
            <Icon name={timing() ? 'chevron-down' : 'chevron-right'} size={14} tone="muted-foreground" />
          </Press>
          <IconButton
            size="sm"
            icon="crosshair"
            label={tr('preview.element_seek_start', { name: props.name })}
            onPress={props.onSeek}
            testID={'element-seek-start-' + props.id}
          />
        </View>
        <If when={timing()}>
          <ElementTiming element={props.id} start={props.start} end={props.end} sound={props.sound} />
        </If>
      </View>
    </Branch>
  );
}
