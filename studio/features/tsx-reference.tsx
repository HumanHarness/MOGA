// A component's layout binding is picked in the caller. Local node references stay wired in the graph.
import { computed, Text } from 'nsh';
import { sourceOf, type Value } from '../../core/tsx-values.ts';
import { Picker } from '../ui/select';
import { layoutTargets } from './graph-model';
import { tsxState } from './tsx-open';

export function ReferenceField(props: {
  at: { layer: string; node: string; attr: string };
  id: string;
  v: Extract<Value, { kind: 'ref' }>;
  source: (src: string) => void;
}) {
  const items = computed(() => {
    const tree = tsxState().tree;
    return tree && !props.at.layer && !props.v.list ? layoutTargets(tree, props.at.node, props.at.attr) : [];
  });
  return (
    <If
      when={items().length}
      else={
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID={props.id + '-ref'}>
          {props.v.ids.join(' · ')}
        </Text>
      }
    >
      <Picker
        label={props.at.attr}
        items={items()}
        value={props.v.ids[0]!}
        placeholder={props.v.ids[0]}
        size="sm"
        onChange={(id) => props.source(sourceOf({ ...props.v, ids: [id] }))}
        testID={props.id + '-target'}
      />
    </If>
  );
}
