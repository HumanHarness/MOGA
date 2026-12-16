import { computed, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { Button } from '../ui/button';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { Switch } from '../ui/switch';
import { earlier, drivers, mapTargets, mapSource, mappedValue, type Mapping } from '../../core/tsx-mapping.ts';
import { tsxOpen, editTsx } from './tsx-open';
import { mappingInputValue } from './mapping-value';
import { CurveChoice } from './mapping-curve';
import type { MappingCurve } from '../../core/mapping-input.ts';

export const graphMapping = scoped<string | null>(null);
const title = (d: { element: string; attr: string }) => d.element + '.' + d.attr;
export const canMap = () => !!tsxOpen() && drivers(tsxOpen()!.tree).length > 0;
export function MappingEditor(props: { detail?: { element: string; attr: string; map: Mapping; preview: (m: Mapping | null) => void } }) {
  const tree = tsxOpen()!.tree;
  const sources = drivers(tree).filter((d) => !props.detail || earlier(tree, d.element, props.detail.element));
  if (!sources.length) return null;
  const instances = [...new Set(sources.map((s) => s.element))];
  const curve = signal<MappingCurve>('linear');
  const targets = mapTargets(tree).filter(
    (t) => (!props.detail || title(t) === title(props.detail)) && !sources.some((d) => d.attr === 'value' && title(d) === title(t)),
  );
  const target = signal(
    targets.find((t) => title(t) === graphMapping()) ??
      targets.find((t) => t.map) ??
      targets.find((t) => !t.locked && earlier(tree, sources[0]!.element, t.element)),
  );
  const source = signal(sources[0]!);
  const min = signal('0'),
    max = signal('1'),
    low = signal('0'),
    high = signal('1'),
    limit = signal(false);
  const reset = () => {
    const m = props.detail?.map ?? target()?.map;
    source.set(sources.find((s) => m && title(m) === title(s)) ?? (earlier(tree, source().element, target()?.element ?? '') ? source() : sources[0]!));
    curve.set(m?.curve ?? 'linear');
    min.set(String(m?.min ?? source().min));
    max.set(String(m?.max ?? source().max));
    low.set(String(m?.low ?? 0));
    high.set(String(m?.high ?? 1));
    limit.set(m?.clamp ?? false);
  };
  reset();
  const ranges = [
    { key: 'min', value: min },
    { key: 'max', value: max },
    { key: 'low', value: low },
    { key: 'high', value: high },
  ];
  const selectSource = (element: string, attr: string) => {
    const inputs = sources.filter((s) => s.element === element);
    source.set(inputs.find((s) => s.attr === attr) ?? inputs[0]!);
    min.set(String(source().min));
    max.set(String(source().max));
    if (!earlier(tree, source().element, target()?.element ?? '')) target.set(targets.find((t) => !t.locked && earlier(tree, source().element, t.element)));
  };
  const mapping = computed(() => ({
    ...source(),
    min: Number(min()),
    max: Number(max()),
    low: Number(low()),
    high: Number(high()),
    clamp: limit(),
    curve: curve(),
  }));
  const valid = () =>
    earlier(tree, source().element, target()?.element ?? '') &&
    ranges.every((r) => r.value().trim() && Number.isFinite(Number(r.value()))) &&
    mapping().max > mapping().min;
  const input = () => mappingInputValue(source());
  const output = () => mappedValue(mapping(), input());
  const commit = async (detach = false) => {
    const t = target();
    if (!t || t.locked || !valid()) return;
    if (props.detail) return props.detail.preview(mapping());
    if (
      await editTsx({
        set: { guard: 'mapping', element: t.element, attr: t.attr, expected: t.expected, value: detach ? '{' + output() + '}' : mapSource(mapping()) },
      })
    )
      graphMapping.set(null);
  };
  return (
    <View class="gap-(--space-1) bg-surface-container px-(--space-2) py-(--space-1)" testID="graph-map">
      <View class="flex-row items-center gap-(--space-1)">
        <Picker
          size="sm"
          label={tr('graph.ports')}
          value={source().element}
          items={instances.map((value) => ({ title: value, value, disabled: !targets.some((t) => !t.locked && earlier(tree, value, t.element)) }))}
          onChange={(v) => selectSource(v, source().attr)}
          testID="graph-map-driver"
        />
        <Picker
          size="sm"
          label={tr('graph.ports')}
          value={source().attr}
          items={sources.filter((s) => s.element === source().element).map((s) => ({ title: s.attr, value: s.attr }))}
          onChange={(v) => selectSource(source().element, v)}
          testID="graph-map-port"
        />
        <Text class="tabular-nums text-foreground">{Number.isFinite(input()) && valid() ? input().toFixed(2) + ' → ' + output().toFixed(2) : '→'}</Text>
        <Picker
          size="sm"
          label={tr('graph.mapping')}
          value={target() ? title(target()!) : null}
          items={targets.map((t) => ({
            title: title(t) + (t.locked ? ' · ' + tr('graph.keep') : ''),
            value: title(t),
            disabled: t.locked || !earlier(tree, source().element, t.element),
          }))}
          onChange={(v) => {
            target.set(targets.find((t) => title(t) === v));
            reset();
          }}
          testID="graph-map-target"
        />
        <CurveChoice
          id="graph-map-curve"
          curve={curve()}
          onChange={(c) => {
            curve.set(c);
            if (c !== 'linear') limit.set(true);
          }}
        />
        <Button
          size="sm"
          variant="text"
          label={tr('graph.comp_cancel')}
          onPress={() => (props.detail ? props.detail.preview(null) : graphMapping.set(null))}
          testID="graph-map-cancel"
        />
      </View>
      <If when={!target()?.locked && target()} else={<Text class="text-muted-foreground">{tr('graph.keep') + ' · ' + target()?.src.slice(0, 110)}</Text>}>
        <View class="flex-row items-center gap-(--space-1)">
          <Each of={ranges} key={(r) => r.key}>
            {(r) => (
              <View class="flex-row items-center gap-(--space-1)">
                <If when={r().key === 'low'}>
                  <Text class="text-foreground">→</Text>
                </If>
                <View class="w-20">
                  <TextField selectTextOnFocus value={r().value()} label={r().key} testID={'graph-map-' + r().key} onChange={(v) => r().value.set(v)} />
                </View>
              </View>
            )}
          </Each>
          <Button
            size="sm"
            variant="text"
            label="⇄"
            testID="graph-map-flip"
            onPress={() => {
              const a = low();
              low.set(high());
              high.set(a);
            }}
          />
          <Text class="text-foreground">clamp</Text>
          <Switch disabled={curve() !== 'linear'} label="clamp" checked={limit()} onChange={(on) => limit.set(on)} testID="graph-map-clamp" />
          <Button
            size="sm"
            label={tr(props.detail ? 'graph.review' : 'graph.apply')}
            disabled={!valid()}
            onPress={() => void commit()}
            testID="graph-map-apply"
          />
          <If when={!props.detail && target()?.map}>
            <Button
              size="sm"
              variant="text"
              disabled={!Number.isFinite(output())}
              label={tr('graph.detach')}
              onPress={() => void commit(true)}
              testID="graph-map-detach"
            />
          </If>
        </View>
      </If>
    </View>
  );
}
