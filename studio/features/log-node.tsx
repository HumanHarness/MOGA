import { Scroll, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { layerLogAttrs } from '../../core/tsx-inputs.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { ValueRow } from './tsx-nodes';

// A media layer always reads its pixels before any grade. Its fixed node edits the layer itself.
export function LogNode(props: { layer: TsxEl }) {
  const inputs = () => Object.entries(layerLogAttrs(props.layer)).map(([name, src]) => ({ name, src }));
  return (
    <Scroll class="flex-1">
      <View class="items-center p-(--space-4)">
        <Text class="text-(length:--type-label-medium) text-muted-foreground">
          {props.layer.tag} · {props.layer.id}
        </Text>
        <View class="bg-outline" style={{ width: 1, height: 20 }} />
        <View class="rounded-(--radius-sm) bg-surface-container-high p-(--space-3)" style={{ width: 360 }} testID="graph-log">
          <Text class="text-(length:--type-title-small) text-primary">{tr('library.log_menu')}</Text>
          <Each of={inputs()} key={(item) => props.layer.id + '/' + item.name + '/' + item.src}>
            {(item) => (
              <ValueRow graph layer="" node={props.layer.id} tag={props.layer.tag} name={item().name} src={item().src} last={item().name === 'logStrength'} />
            )}
          </Each>
        </View>
        <View class="bg-outline" style={{ width: 1, height: 20 }} />
        <Text class="text-(length:--type-label-medium) text-muted-foreground">Output</Text>
      </View>
    </Scroll>
  );
}
