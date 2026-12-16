import { computed, Scroll, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scopedComputed } from '../scope';
import { Icon } from '../ui/icon';
import { Button } from '../ui/button';
import { dependencies, type Dependency } from '../../core/tsx-dependencies.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { readMap } from '../../core/tsx-mapping.ts';
import { tsxOpen } from './tsx-open';
import { byName, params, shown } from './params';
import { mappingInputValue } from './mapping-value';
import { curveTitle } from './mapping-curve';
import { showMapping } from './graph-focus';
import { canMap, graphMapping } from './graph-mapping';
import type { CompWire } from './graph-model';
import { downstream, traceChain } from './trace-path';
import { currentTrace, traceSelection } from './trace-state';

type End = Dependency['from'];
const element = (e: End) => e.path.split('/').slice(1).join('/');
const name = (e: End) => element(e) + '.' + e.attr;
const param = (e: End) => byName().get(element(e) + '/' + e.attr);
const label = 'text-(length:--type-label-medium) truncate';
const muted = label + ' text-muted-foreground';
const number = 'tabular-nums font-medium text-foreground';
function value(e: End) {
  const x = param(e);
  if (x && x.type !== 'number' && params()) return String(shown(params()!, x) ?? '—');
  const n = mappingInputValue({ element: element(e), attr: e.attr });
  const val = Number.isFinite(n) ? String(Number(n.toFixed(3))) : x && params() ? String(shown(params()!, x) ?? '—') : '—';
  return val + (val === '—' ? '' : (x?.unit ?? ''));
}

function Relation(props: { edge: Dependency }) {
  const to = () => props.edge.to;
  const relation = () => (to().attr === 'parent' ? tr('graph.comp_parent') : to().attr === 'matte' ? tr('graph.comp_matte') : tr('graph.trace_reference'));
  const mapping = computed(() => {
    const at = findElement(tsxOpen()!.tree, to().path);
    return 'el' in at ? readMap(at.el.attrs[to().attr] ?? '') : null;
  });
  return (
    <If when={props.edge.kind === 'prop'} else={<Text class={muted}>{relation()}</Text>}>
      <If
        when={mapping()}
        else={
          <If when={canMap()} else={<Text class={muted}>{tr('graph.trace_reference')}</Text>}>
            <Button size="sm" variant="text" label={tr('graph.mapping')} onPress={() => graphMapping.set(name(to()))} />
          </If>
        }
      >
        {(m) => (
          <Button
            size="sm"
            variant="tonal"
            icon="sliders-horizontal"
            label={curveTitle(m().curve)}
            testID={'graph-source-' + name(to())}
            onPress={() => showMapping(element(to()), to().attr)}
          />
        )}
      </If>
    </If>
  );
}
function EndPoint(props: { end: End; reference?: boolean; id: string; block?: boolean; locate: (e: End) => void }) {
  const e = () => props.end;
  const count = () => param(e())?.stops?.length ?? 0;
  const attr = () => (param(e())?.owner !== undefined ? param(e())!.label : e().attr);
  const go = () => props.locate(e());
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={name(e())}
      onPress={go}
      testID={props.id}
      class={
        props.block
          ? 'rounded-(--radius-xl) bg-surface-container hover:bg-accent p-(--space-3) gap-(--space-2)'
          : 'h-9 flex-row items-center gap-(--space-2) rounded-(--radius) hover:bg-accent px-(--space-2)'
      }
      style={{ width: props.block ? 210 : 228 }}
    >
      <If
        when={props.block}
        else={
          <>
            <Text class={label + ' flex-1 min-w-0 text-primary'}>{props.reference ? element(e()) : param(e())?.owner !== undefined ? attr() : name(e())}</Text>
            <If when={!props.reference}>
              <Text class={label + ' ' + number + ' max-w-20'}>{value(e())}</Text>
            </If>
          </>
        }
      >
        <>
          <View class="flex-row items-center justify-between gap-(--space-1)">
            <Icon name={param(e())?.owner !== undefined ? 'sliders-horizontal' : 'layers'} size={16} tone="primary" />
            <Text class={label + ' font-medium text-primary flex-1 min-w-0'}>{element(e())}</Text>
            <If when={count() > 0}>
              <Text class={muted + ' tabular-nums'}>{'◆ ' + count()}</Text>
            </If>
          </View>
          <View class="flex-row items-center gap-(--space-1)">
            <Text class={muted + ' flex-1 min-w-0'}>{attr()}</Text>
            <Text class={number + ' truncate max-w-28 text-(length:--type-title-large)'}>{value(e())}</Text>
          </View>
        </>
      </If>
    </View>
  );
}
const data = scopedComputed(() => {
  const file = tsxOpen();
  return file ? dependencies(file.tree) : { edges: [], diagnostics: [] };
});
function layerEdges(layer: string) {
  return data().edges.filter((e) => (e.from.layer === layer || e.to.layer === layer) && e.from.layer !== e.to.layer);
}
const selected = scopedComputed(() => {
  const t = currentTrace(),
    root = tsxOpen()?.tree.root[0];
  if (!t || !root) return [];
  if (t.source) return downstream(data().edges, root.id + '/' + t.source);
  return t.layer ? layerEdges(t.layer) : data().edges;
});
const chain = scopedComputed(() => (data().diagnostics.length ? null : traceChain(selected())));
export function traceLabel() {
  const source = currentTrace()?.source;
  return source ? (byName().get(source)?.label ?? source) : tr('graph.local');
}
export function TraceToggle() {
  const toggle = () => {
    const t = currentTrace();
    if (t) traceSelection.set({ ...t, list: !t.list });
  };
  return (
    <If when={chain()}>
      <Button size="sm" variant="text" testID="trace-toggle" label={currentTrace()?.list ? tr('panel.graph') : tr('graph.trace_list')} onPress={toggle} />
    </If>
  );
}
const identity = (e: Dependency) => JSON.stringify(e);
function TraceList(props: { full?: boolean; edges: readonly Dependency[]; locate: (e: End) => void }) {
  return (
    <Scroll class={props.full ? 'flex-1' : 'max-h-24'} testID="trace-list">
      <If when={data().diagnostics.length}>
        <Text class={muted}>{data().diagnostics.join(' · ')}</Text>
      </If>
      <If when={!props.edges.length && !data().diagnostics.length}>
        <Text class={muted + ' px-(--space-2)'}>{tr('graph.trace_empty')}</Text>
      </If>
      <If when={props.edges.length}>
        <Scroll horizontal>
          <View class="rounded-(--radius-lg) bg-surface-container p-(--space-2)">
            <View class="flex-row items-center">
              <Text class={muted + ' px-(--space-2)'} style={{ width: 228 }}>
                {tr('graph.trace_from')}
              </Text>
              <Text class={muted + ' text-center'} style={{ width: 146 }}>
                {tr('graph.trace_via')}
              </Text>
              <Text class={muted + ' px-(--space-2)'} style={{ width: 228 }}>
                {tr('graph.trace_to')}
              </Text>
            </View>
            <Each of={props.edges} key={identity}>
              {(e) => (
                <View class="flex-row items-center">
                  <EndPoint reference={e().kind === 'link' || e().from.attr === 'ref'} end={e().from} id={'graph-from-' + name(e().to)} locate={props.locate} />
                  <View class="flex-row items-center justify-center gap-(--space-1)" style={{ width: 146 }}>
                    <Relation edge={e()} />
                    <Text class={muted}>→</Text>
                  </View>
                  <EndPoint reference={e().kind === 'link'} end={e().to} id={'graph-to-' + name(e().to)} locate={props.locate} />
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </If>
    </Scroll>
  );
}
export function Trace(props: { wire: CompWire | null; layer?: string; full?: boolean; locate: (e: End) => void }) {
  const edges = computed(() => {
    if (props.full) return selected();
    if (props.layer) return layerEdges(props.layer);
    const wire = props.wire;
    return wire ? data().edges.filter((e) => e.from.layer === wire.from && e.to.layer === wire.to && e.to.attr === wire.attr) : [];
  });

  return (
    <If when={props.full || edges().length || data().diagnostics.length}>
      <View class={props.full ? 'flex-1 px-(--space-2)' : 'px-(--space-2)'} testID="graph-trace">
        <If when={props.full && !currentTrace()?.list ? chain() : null} else={<TraceList full={props.full} edges={edges()} locate={props.locate} />}>
          {(line) => (
            <Scroll horizontal class="flex-1" contentClass="grow items-center justify-center" testID="trace-chain">
              <View class="flex-row items-center">
                <EndPoint block end={line()[0]!.from} id={'graph-from-' + name(line()[0]!.to)} locate={props.locate} />
                <Each of={line()} key={identity}>
                  {(e) => (
                    <View class="flex-row items-center">
                      <View class="h-2 w-2 rounded-(--radius-full) bg-primary" />
                      <View class="h-0.5 w-8 bg-primary" />
                      <Relation edge={e()} />
                      <View class="h-0.5 w-8 bg-primary" />
                      <Text class="text-primary">▶</Text>
                      <EndPoint block end={e().to} id={'graph-to-' + name(e().to)} locate={props.locate} />
                    </View>
                  )}
                </Each>
              </View>
            </Scroll>
          )}
        </If>
      </View>
    </If>
  );
}
