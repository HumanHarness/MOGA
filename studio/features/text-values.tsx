// A text's values in a TSX composition's tab (docs/decisions/text-animators.md §3), grouped as its rows on the timeline
// are (unit-rows.ts): its own values, then its 逐字动画 header (units-header.tsx) with its animator's values under it, a
// step in, unit values named in words. split, stagger and unitMask are the header's, not rows of their own. Writes go
// through the tab's edit queue, as every value row's do.
import { type JSX, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { isAnimatorAttr, isUnitValue, unitOrder, type UnitAttr } from '../../core/text-animator.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { Branch } from './preview-branch';
import { editTsx, tsxState } from './tsx-open';
import { IN_HEAD } from './unit-rows';
import { animatorOf, UnitsHeader, type UnitsWrite } from './units-header';

export type RowProps = { last: boolean; tag: string; layer: string; node: string; name: string; src: string; label?: string; step?: boolean };

/** A setting's value as written, when it is one value. */
const literal = (src: string | undefined) => {
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'text' ? v.text : v.kind === 'number' ? v.n : v.kind === 'switch' ? v.on : undefined;
};

export function TextValues(props: {
  node: TsxEl;
  names: string[];
  sources: Record<string, string>;
  all: boolean;
  more?: boolean;
  row: (p: RowProps) => JSX.Element;
}) {
  const ValueRow = props.row;
  const own = () => props.names.filter((n) => !isAnimatorAttr(n));
  const rank = (n: string) => (isUnitValue(n) ? unitOrder(n) : Number.MAX_SAFE_INTEGER);
  const units = () => props.names.filter((n) => isAnimatorAttr(n) && !IN_HEAD.includes(n)).sort((a, b) => rank(a) - rank(b));
  const headed = () => props.all || units().length > 0;
  const start = () => {
    const tree = tsxState().tree;
    const found = tree ? findElement(tree, props.node.id) : null;
    const span = tree && found && 'path' in found ? windowOf(tree, found.path) : null;
    return span && 'start' in span ? span.start : 0;
  };
  const animator = () => {
    const src = props.sources;
    const stagger = literal(src.stagger);
    return animatorOf(
      props.node.id,
      new Set(Object.keys(props.node.attrs)),
      literal(src.split),
      typeof stagger === 'number' ? stagger : null,
      literal(src.unitMask) === true,
      start(),
    );
  };
  const write: UnitsWrite = (sets) => editTsx({ sets: sets.map((s) => ({ element: props.node.id, attr: s.attr, value: s.value })) });
  const last = (n: string, list: string[], after: boolean) => !after && !props.more && list.at(-1) === n;
  return (
    <View>
      <Each of={own().map((name) => ({ name, src: props.sources[name]! }))} key={(x) => x.name + '=' + x.src}>
        {(x: () => { name: string; src: string }) => (
          <ValueRow last={last(x().name, own(), headed())} tag="Text" layer="" node={props.node.id} name={x().name} src={x().src} />
        )}
      </Each>
      <If when={headed()}>
        <Branch last={!props.more && units().length === 0}>
          <View class="ml-(--space-8)">
            <UnitsHeader id={props.node.id} animator={animator} write={write} height={40} indent={0} scope="tsx" />
          </View>
        </Branch>
      </If>
      <Each of={units().map((name) => ({ name, src: props.sources[name]! }))} key={(x) => x.name + '=' + x.src}>
        {(x: () => { name: string; src: string }) => (
          <ValueRow
            last={last(x().name, units(), false)}
            tag="Text"
            layer=""
            node={props.node.id}
            name={x().name}
            src={x().src}
            label={isUnitValue(x().name) ? tr(`timeline.unit_${x().name as UnitAttr}`) : undefined}
            step
          />
        )}
      </Each>
    </View>
  );
}
