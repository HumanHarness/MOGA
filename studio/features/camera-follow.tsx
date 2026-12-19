// What a Camera follows, in its transform group (camera-values.tsx; docs/decisions/camera.md §4c, issue 627): a layer
// beside it, or none (its own place). Picking writes move_camera { follow } at the playhead, one change: the place it had
// (a baked path too) is parked whole and the camera starts centred on the layer at life size; 无 brings the place back.
// While it follows, its spring is two numbers by feel (bounce and how long it lags), each written once when the hand
// lets go, and its x, y, z rows below are its offset from the layer. The engine works the path out every frame
// (engine/format/src/format/follow.rs), so nothing here bakes or tunes a frame.
import { Text, View, signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { followable, followOf, SPRING } from '../../core/camera-follow.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { op } from '../api';
import { here, scopedComputed } from '../scope';
import { playhead, refresh, tell } from '../store';
import { IconButton } from '../ui/button';
import { NumberField } from '../ui/scrub';
import { Picker } from '../ui/select';
import { errorWords } from './error-words';
import { pickLayer } from './feedback';
import { pickTsx } from './tsx-picked';
import { tsxState } from './tsx-open';

const NONE = '';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const composition = scopedComputed(() => tsxState().path ?? '');

export function CameraFollow(props: { node: TsxEl }) {
  const follow = () => followOf(props.node);
  const spring = () => {
    const s = follow().spring;
    return s && typeof s !== 'string' ? s : SPRING;
  };
  const beside = () => followable(tsxState().tree?.root[0]?.children ?? [], props.node.id);
  const write = (to: unknown) => {
    const w = here();
    void op('move_camera', { composition: composition(), camera: props.node.id, at: +Math.max(0, playhead()).toFixed(4), follow: to }, w).then(
      () => void w.run(refresh),
      (e: unknown) => w.run(() => tell(errorWords(e))),
    );
  };
  const reveal = () => {
    const id = follow().on;
    if (!id) return;
    pickLayer('', id);
    pickTsx({ kind: 'layer', layer: id });
  };
  // a number by feel, drawn as it is dragged and written once when it is let go
  const feel = (key: 'bounce' | 'duration', label: string, min: number, max: number, step: number) => {
    const draft = signal<number | null>(null);
    return (
      <View class="flex-row items-center gap-(--space-1)">
        <Text class={SMALL + ' text-muted-foreground'}>{label}</Text>
        <NumberField
          value={draft() ?? spring()[key]}
          min={min}
          max={max}
          step={step}
          decimals={2}
          onChange={(n) => draft.set(n)}
          onEnd={(n) => {
            draft.set(null);
            if (follow().on && n !== spring()[key]) write({ on: follow().on, [key]: n });
          }}
          label={label}
          testID={`camera-follow-${key}-${props.node.id}`}
        />
      </View>
    );
  };
  return (
    <View class="ml-(--space-4) gap-(--space-1) py-(--space-1)" testID={'camera-follow-' + props.node.id}>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground">{tr('timeline.camera_follow')}</Text>
        <Picker
          label={tr('timeline.camera_follow')}
          value={follow().on ?? NONE}
          items={[{ value: NONE, title: tr('timeline.camera_follow_none'), icon: 'unlink' }, ...beside().map((id) => ({ value: id, title: id }))]}
          onChange={(v) => write(v === NONE ? null : v)}
          testID={'camera-follow-pick-' + props.node.id}
        />
        <If when={follow().on}>
          <IconButton
            size="sm"
            icon="crosshair"
            label={tr('timeline.camera_follow_reveal')}
            onPress={reveal}
            testID={'camera-follow-reveal-' + props.node.id}
          />
          <IconButton
            size="sm"
            icon="unlink"
            label={tr('timeline.camera_follow_clear')}
            onPress={() => write(null)}
            testID={'camera-follow-clear-' + props.node.id}
          />
        </If>
      </View>
      <If when={follow().on}>
        <View class="flex-row flex-wrap items-center gap-(--space-2) ml-(--space-4)">
          {feel('bounce', tr('timeline.camera_follow_bounce'), 0, 0.95, 0.05)}
          {feel('duration', tr('timeline.camera_follow_duration'), 0.05, 10, 0.05)}
        </View>
        <Text class={SMALL + ' text-muted-foreground ml-(--space-4)'} testID={'camera-follow-offset-' + props.node.id}>
          {tr('timeline.camera_follow_offset', { name: follow().on ?? '' })}
        </Text>
        <If when={follow().parked}>
          <Text class={SMALL + ' text-muted-foreground ml-(--space-4)'} testID={'camera-follow-parked-' + props.node.id}>
            {tr('timeline.camera_follow_parked')}
          </Text>
        </If>
      </If>
    </View>
  );
}
