// A component's layout binding is picked in the caller. Local node references stay wired in the graph.
import { computed, Text } from 'nsh';
import { sourceOf, type Value } from '../../core/tsx-values.ts';
import { Picker } from '../ui/select';
import { layoutTargets } from './graph-model';
import { t as tr } from 'nsh/i18n';
import { findElement } from '../../core/tsx-attr.ts';
import { editTsx, tsxState } from './tsx-open';

export function ReferenceField(props: {
  at: { layer: string; node: string; attr: string };
  id: string;
  v: Extract<Value, { kind: 'ref' }>;
  source: (src: string) => void;
}) {
  const at = () => {
    const tree = tsxState().tree;
    if (!tree || props.at.layer || props.v.list) return;
    const item = findElement(tree, props.at.node);
    return 'el' in item && tree.definitions?.[item.el.tag]?.inputs[props.at.attr]?.type === 'layout' ? item.el : undefined;
  };
  const items = computed(() => {
    const tree = tsxState().tree;
    return tree && !props.at.layer && !props.v.list ? layoutTargets(tree, props.at.node, props.at.attr) : [];
  });
  return (
    <If
      when={items().length || at()}
      else={
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID={props.id + '-ref'}>
          {props.v.ids.join(' · ')}
        </Text>
      }
    >
      <Picker
        label={props.at.attr}
        items={at() ? [{ value: '', title: tr('graph.comp_none') }, ...items()] : items()}
        value={props.v.ids[0] ?? ''}
        placeholder={props.v.ids[0]}
        size="sm"
        onChange={(id) => {
          const el = at(),
            value = sourceOf({ ...props.v, ids: [id] });
          if (el)
            void editTsx({
              set: { guard: 'layout', element: el.id, attr: props.at.attr, value: id ? value : null, expected: el.attrs[props.at.attr] ?? null },
            });
          else props.source(value);
        }}
        testID={props.id + '-target'}
      />
    </If>
  );
}
