// A projection of the selected TSX expression. Moving the range keeps a single
// draft across the graph, the attribute row and chat until the user applies it.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed } from '../scope';
import { open } from '../panels';
import { playhead } from '../store';
import { Button, IconButton } from '../ui/button';
import { Slider, NumberField } from '../ui/scrub';
import { MappingEditor, canMap } from './graph-mapping';
import { controls } from '../../core/tool-bindings.ts';
import { mappedValue, mapSource, readMap, planMapping, type Mapping } from '../../core/tsx-mapping.ts';
import { valueOf, valueAt } from '../../core/tsx-values.ts';
import type { MappingInput } from '../../core/mapping-input.ts';
import { editTsx, tsxOpen, tsxState } from './tsx-open';
import { focusParam, byName, params, shown } from './params';
import { pickTsx } from './tsx-picked';
import { draft, validDraft, original } from './held-mapping';
import { viewOnlyNow } from './read-only';

type Target = { element: string; attr: string };
type Focus = Target & { path: string };
const focus = scoped<Focus | null>(null);
const small = 'text-(length:--type-body-small) text-muted-foreground';
const title = 'text-(length:--type-label-large) font-medium text-foreground';
const number = 'text-(length:--type-title-large) text-foreground';
const fmt = (n: number) => (Number.isFinite(n) ? String(+n.toFixed(3)) : '…');
const label = (t: Target) => t.element + '.' + t.attr;
function current(t: Target) {
  const d = validDraft();
  if (d && label(d) === label(t)) return d.map;
  const raw = original(t);
  return raw ? readMap(raw) : null;
}
export const focusedMap = scopedComputed(() => {
  const t = focus();
  if (!t || t.path !== tsxOpen()?.path || !current(t)) return null;
  return t;
});
function driverName(m: Mapping) {
  const tree = tsxOpen()?.tree;
  const c = tree && controls(tree).find((c) => c.element === m.element && c.attr === m.attr && c.type === 'slider');
  return typeof c?.label === 'string' ? c.label : typeof c?.id === 'string' ? c.id : label(m);
}
function stops(m: Mapping) {
  const raw = original(m),
    v = raw ? valueOf(raw) : null;
  return v?.kind === 'keys' ? v.stops.length : 0;
}
function asInput(m: Mapping, n: number) {
  return m.min === 0 && m.max === 1 ? fmt(n * 100) + '%' : fmt(n);
}
function input(m: Mapping) {
  const x = byName().get(m.element + '/' + m.attr),
    p = params();
  if (x && p) return Number(shown(p, x));
  const raw = original(m),
    v = raw ? valueOf(raw) : null;
  return v?.kind === 'number' ? v.n : v?.kind === 'keys' && v.numeric ? valueAt(v.stops, playhead()) : NaN;
}
function setFocus(t: Target) {
  const file = tsxOpen();
  if (!file) return;
  focus.set({ element: t.element, attr: t.attr, path: file.path });
  open('graph');
}
export function showMapping(element: string, attr: string) {
  setFocus({ element, attr });
}
function locate(t: Target) {
  const path = t.element.split('/');
  pickTsx(path.length === 1 ? { kind: 'layer', layer: path[0]! } : { kind: 'node', layer: path[0]!, node: path.at(-1)! });
  focusParam(path.join('/') + '/' + t.attr);
  open('preview');
}
function clear() {
  draft.set(null);
}
function accept() {
  const d = validDraft();
  if (!d || viewOnlyNow() || tsxState().phase !== 'ready') return;
  const { element, attr, expected } = d,
    w = here();
  void editTsx({ set: { guard: 'mapping', element, attr, expected, value: mapSource(d.map) } }).then((ok) =>
    w.run(() => {
      if (ok && draft() === d) clear();
    }),
  );
}
function compare() {
  const d = validDraft();
  if (d) draft.set({ ...d, compare: !d.compare });
}
function Actions(props: { prefix: string }) {
  return (
    <If when={validDraft()}>
      {(d) => (
        <View class="flex-row items-center gap-(--space-1)">
          <IconButton
            size="sm"
            testID={props.prefix + '-compare'}
            icon={d().compare ? 'eye-off' : 'git-compare'}
            label={tr('graph.compare')}
            onPress={compare}
          />
          <Button size="sm" variant="text" testID={props.prefix + '-cancel'} label={tr('graph.comp_cancel')} onPress={clear} />
          <Button
            size="sm"
            testID={props.prefix + '-apply'}
            label={tr('graph.apply')}
            disabled={viewOnlyNow() || tsxState().phase !== 'ready'}
            onPress={accept}
          />
        </View>
      )}
    </If>
  );
}
function High(props: { target: Target; prefix: string }) {
  const map = () => current(props.target)!;
  const range = computed(() => {
    const a = original(props.target),
      m = a && readMap(a);
    return m ? Math.max(1, Math.abs(m.low), Math.abs(m.high)) * 2 : 100;
  });
  const change = (high: number) => {
    const file = tsxOpen(),
      expected = original(props.target);
    if (!file || expected === undefined || !Number.isFinite(high) || viewOnlyNow()) return;
    draft.set({ element: props.target.element, attr: props.target.attr, expected, path: file.path, map: { ...map(), high }, compare: false });
  };
  const step = () => (range() > 10 ? 0.1 : 0.01);
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <View class="flex-1">
        <Slider
          size="sm"
          label={tr('graph.upper')}
          min={-range()}
          max={range()}
          step={step()}
          value={map().high}
          onChange={change}
          onEnd={change}
          testID={props.prefix + '-slider'}
        />
      </View>
      <NumberField
        min={-1e6}
        max={1e6}
        step={step()}
        value={map().high}
        label={tr('graph.upper')}
        onChange={change}
        onEnd={change}
        onSet={change}
        testID={props.prefix + '-high'}
      />
    </View>
  );
}
function Convert(props: { target: Target; prefix: string }) {
  const confirm = signal(false);
  const plan = computed(() => {
    const file = tsxOpen();
    if (!file || validDraft()) return null;
    try {
      return planMapping(file.tree, props.target.element, { attr: props.target.attr, action: 'keys' });
    } catch {
      return null;
    }
  });
  const apply = () => {
    const p = plan();
    if (!p || viewOnlyNow()) return;
    void editTsx({ set: { element: p.element, attr: p.attr, value: p.value, expected: p.expected, guard: 'independent' } });
  };
  return (
    <If when={plan()}>
      <If
        when={confirm()}
        else={<Button size="sm" variant="text" icon="unlink" label={tr('graph.to_keys')} testID={props.prefix + '-keys'} onPress={() => confirm.set(true)} />}
      >
        <View class="gap-(--space-1)">
          <Text class={small + ' tabular-nums'}>{tr('graph.keys_hint')}</Text>
          <View class="flex-row">
            <Button variant="text" size="sm" label={tr('graph.comp_cancel')} onPress={() => confirm.set(false)} />
            <Button size="sm" testID={props.prefix + '-confirm'} label={tr('graph.apply')} onPress={apply} />
          </View>
        </View>
      </If>
    </If>
  );
}
export function DrivenField(props: { target: Target; id: string }) {
  const expanded = signal(false);
  const m = () => current(props.target)!;
  return (
    <View class="flex-1 gap-(--space-1) rounded-(--radius-lg) bg-secondary-container p-(--space-2)">
      <View class="flex-row items-center gap-(--space-1)">
        <Button size="sm" variant="tonal" icon="link" label={driverName(m())} testID={props.id + '-binding'} onPress={() => expanded.set(!expanded())} />
        <Text class={title + ' flex-1 text-right tabular-nums'}>{fmt(mappedValue(m(), input(m())))}</Text>
        <IconButton size="sm" icon="workflow" label={tr('graph.source')} testID={props.id + '-graph'} onPress={() => setFocus(props.target)} />
      </View>
      <If when={expanded()}>
        <Text class={small + ' tabular-nums'}>{tr('graph.upper')}</Text>
        <High target={props.target} prefix={props.id} />
        <If when={validDraft() && label(validDraft()!) === label(props.target)}>
          <Actions prefix={props.id} />
        </If>
        <Convert target={props.target} prefix={props.id} />
      </If>
    </View>
  );
}
function Wire(props: { narrow: boolean }) {
  return (
    <View class={props.narrow ? 'h-4 items-center justify-center' : 'w-10 flex-row items-center'}>
      <View class="h-2 w-2 rounded-(--radius-full) bg-primary" />
      <View class={props.narrow ? 'w-0.5 flex-1 bg-primary' : 'h-0.5 flex-1 bg-primary'} />
      <View class="h-2 w-2 rounded-(--radius-full) bg-primary" />
    </View>
  );
}
export function MappingDetail(props: { reveal: (path: string[], attr: string) => void }) {
  const show = (t: Target) => {
    locate(t);
    props.reveal(t.element.split('/'), t.attr);
  };
  const narrow = signal(false);
  const t = () => focusedMap()!;
  const m = () => current(t())!;
  const node = () => (narrow() ? '' : 'flex-1 ') + 'gap-(--space-1) rounded-(--radius-lg) bg-surface-container p-(--space-3)';
  const advanced = signal(false);
  const preview = (map: Mapping | null) => {
    const file = tsxOpen(),
      expected = original(t());
    if (file && expected !== undefined && map) draft.set({ ...t(), path: file.path, expected, map, compare: false });
    advanced.set(false);
  };
  const source = () => {
    show(m());
  };
  const close = () => {
    focus.set(null);
    pickTsx({ kind: 'none' });
  };
  return (
    <View class="flex-1 px-(--space-3)" onLayout={(e) => narrow.set(e.bounds.size.width < 640)} testID="mapping-detail">
      <View class="flex-row items-center gap-(--space-1)">
        <Button size="sm" variant="tonal" icon="workflow" label={label(t())} testID="mapping-target" onPress={() => show(t())} />
        <Text class={small + ' flex-1 truncate'}>{validDraft()?.compare ? tr('graph.compare') : tr('graph.local')}</Text>
        <If when={validDraft() && label(validDraft()!) === label(t())}>
          <Actions prefix="mapping" />
        </If>
        <IconButton size="sm" icon="x" label={tr('graph.comp_cancel')} testID="mapping-close" onPress={close} />
      </View>
      <If when={tsxState().refused}>
        <Text class="text-destructive">{tsxState().refused}</Text>
      </If>
      <Scroll class="flex-1" contentClass="grow justify-center py-(--space-2)">
        <View class={narrow() ? '' : 'flex-row items-center'}>
          <View class={node()}>
            <Button size="sm" variant="text" icon="sliders-horizontal" label={driverName(m())} testID="mapping-driver" onPress={source} />
            <Text class={number + ' tabular-nums'} testID="mapping-input">
              {asInput(m(), input(m()))}
            </Text>
            <Text class={small + ' truncate tabular-nums'}>
              {label(m())}
              {stops(m()) ? '    ◆ ' + stops(m()) : ''}
            </Text>
          </View>
          <Wire narrow={narrow()} />
          <View class={node().replace('bg-surface-container', 'bg-secondary-container')}>
            <View class="flex-row items-center">
              <Text class={title + ' flex-1 truncate'}>{tr('graph.upper')}</Text>
              <If when={canMap()}>
                <IconButton size="sm" icon="sliders-horizontal" label={tr('graph.mapping')} testID="mapping-more" onPress={() => advanced.set(!advanced())} />
              </If>
            </View>
            <High target={t()} prefix="mapping" />
            <Text class={small + ' tabular-nums'}>
              {asInput(m(), m().min)} → {fmt(m().low)} · {asInput(m(), m().max)} → {fmt(m().high)}
            </Text>
          </View>
          <Wire narrow={narrow()} />
          <View class={node()}>
            <Button variant="text" size="sm" icon="layers" testID="mapping-output" label={label(t())} onPress={() => show(t())} />
            <Text class={number + ' tabular-nums'} testID="mapping-result">
              {fmt(mappedValue(m(), input(m())))}
            </Text>
            <Convert target={t()} prefix="mapping" />
          </View>
        </View>
        <If when={advanced()}>
          <Scroll horizontal>
            <MappingEditor detail={{ ...t(), map: m(), preview }} />
          </Scroll>
        </If>
      </Scroll>
    </View>
  );
}

export function MappingReview() {
  return (
    <If when={validDraft()}>
      {(d) => (
        <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3)" testID="mapping-review">
          <Text class={title}>
            {driverName(d().map)} → {label(d())}
          </Text>
          <Text class={small + ' tabular-nums'}>
            {asInput(d().map, d().map.min)} → {fmt(d().map.low)} · {asInput(d().map, d().map.max)} → {fmt(d().map.high)}
            {d().map.clamp ? '  ·  clamp' : ''}
          </Text>
          <Text class={small + ' tabular-nums'}>
            {tr('graph.upper')}　{d().expected && readMap(d().expected!) ? fmt(readMap(d().expected!)!.high) + ' → ' : ''}
            {fmt(d().map.high)}
          </Text>
          <View class="flex-row items-center">
            <IconButton size="sm" icon="workflow" label={tr('graph.source')} testID="review-source" onPress={() => setFocus(d())} />
            <View class="flex-1" />
            <Actions prefix="review" />
          </View>
        </View>
      )}
    </If>
  );
}
export function Proposal(props: { input: unknown }) {
  const get = computed(() => {
    const file = tsxOpen();
    const i = props.input as { composition?: string; element?: string; proposeMapping?: MappingInput } | undefined;
    const p = i?.proposeMapping;
    if (!file || !i?.element || file.path !== 'compositions/' + i.composition + '.tsx' || !p || p.expected === undefined || p.action === 'keys') return null;
    try {
      const plan = planMapping(file.tree, i.element, p);
      return plan.after ? { element: plan.element, attr: p.attr, path: file.path, expected: plan.expected, map: plan.after, compare: false } : null;
    } catch {
      return null;
    }
  });
  return (
    <If when={get()}>
      {(d) => (
        <Button
          size="sm"
          variant="tonal"
          icon="workflow"
          label={tr('graph.review') + ' · ' + label(d())}
          testID="mapping-proposal"
          onPress={() => {
            draft.set(d());
            setFocus(d());
            locate(d());
          }}
        />
      )}
    </If>
  );
}
