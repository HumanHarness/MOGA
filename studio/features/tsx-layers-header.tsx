// The tab column's header with several layers picked (docs/decisions/nodes.md §7, the "Several" row; TB13, issue 1243):
// “n 个图层” with a chip per layer (pressed, that layer alone is picked; its × takes it out of the pick), then only the
// transform they share (tsx-layers.ts), 混合 where the layers differ. A drag on a value adds the same amount to each,
// drawn on the stage as it goes and written once as it is let go; a number typed sets each to it. Both are one
// set_tsx_attrs.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { IconButton } from '../ui/button';
import { NumberField } from '../ui/scrub';
import { addLayers, holdLayers, layersDrafts, setLayers } from './held-layers';
import { tsxOpen } from './tsx-open';
import { sharedTransform, type Shared } from './tsx-layers';
import { layerAt, layersPick, pickedLayers } from './tsx-pick';
import { pickTsx, tsxPick } from './tsx-picked';

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** `reveal` opens a layer's row in the list below (tsx-nodes.tsx hands it in). */
export function LayersHeader(props: { reveal: (layer: string) => void }) {
  const ids = () => pickedLayers(tsxPick());
  const layers = () => ids().flatMap((id) => layerAt(tsxOpen()?.tree, id) ?? []);
  const shared = () => sharedTransform(layers());
  return (
    <View class="mx-(--space-2) gap-(--space-2) rounded-(--radius-lg) bg-surface-container-low px-(--space-3) py-(--space-2)" testID="tsx-layers">
      <View class="flex-row items-center gap-(--space-2)">
        <Text class={`flex-1 ${LABEL} font-medium tabular-nums text-foreground`} testID="tsx-layers-n">
          {tr('graph.layers_n', { n: ids().length })}
        </Text>
        <IconButton icon="x" label={tr('graph.layers_clear')} size="sm" onPress={() => pickTsx({ kind: 'none' })} testID="tsx-layers-clear" />
      </View>
      <View class="flex-row flex-wrap gap-(--space-1)">
        <Each of={ids()} key={(id: string) => id}>
          {(id: () => string) => (
            <Chip
              label={id()}
              onPress={() => {
                pickTsx({ kind: 'layer', layer: id() });
                props.reveal(id());
              }}
              onRemove={() => pickTsx(layersPick(ids().filter((x) => x !== id())))}
              testID={`tsx-layers-chip-${id()}`}
            />
          )}
        </Each>
      </View>
      <Text class={`${SMALL} text-muted-foreground`}>{tr('graph.layers_shared')}</Text>
      <If
        when={shared().length}
        else={
          <Text class={`${SMALL} text-muted-foreground`} testID="tsx-layers-none">
            {tr('graph.layers_none_shared')}
          </Text>
        }
      >
        <Each of={shared()} key={(s: Shared) => s.attr}>
          {(s: () => Shared) => <SharedRow shared={s()} />}
        </Each>
      </If>
    </View>
  );
}

/** One shared value: its number when the layers agree, 混合 when not; dragged, the amount added to each. */
function SharedRow(props: { shared: Shared }) {
  const s = () => props.shared;
  const base = () => (s().same ? s().values[0]!.n : 0);
  const draft = () => layersDrafts()[s().attr];
  // the amount a drag has added so far, null while nothing is held
  const by = () => (draft()?.mode === 'add' ? draft()!.v : null);
  const id = () => `tsx-layers-${s().attr}`;
  return (
    <View class="min-h-8 flex-row items-center gap-(--space-2)" testID={id()}>
      <Text class={`w-20 truncate ${SMALL} text-muted-foreground`}>{s().attr}</Text>
      <NumberField
        value={draft()?.mode === 'set' ? draft()!.v : base() + (by() ?? 0)}
        shown={!draft() && !s().same ? tr('graph.mixed') : by() !== null && !s().same ? `${by()! >= 0 ? '+' : ''}${+by()!.toFixed(2)}` : undefined}
        min={-1e6}
        max={1e6}
        step={0.01}
        displayDecimals={2}
        onChange={(n) => holdLayers(s, n - base())}
        onEnd={(n) => void addLayers(s, n - base())}
        onSet={(n) => void setLayers(s, n)}
        label={s().attr}
        testID={`${id()}-field`}
      />
    </View>
  );
}
