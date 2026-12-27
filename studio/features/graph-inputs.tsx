import { Canvas, computed, Scroll, signal, Text, token, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { Button } from '../ui/button';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { isWired, type TsxEl } from '../../core/tsx-tree.ts';
import { type Definition, instanceAttrs } from '../../core/tsx-inputs.ts';
import { valueOf, sourceOf } from '../../core/tsx-values.ts';
import { layoutTargets, type Dependency } from '../../core/tsx-dependencies.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { layerGraph } from './graph-model';
import { editTsx, tsxOpen, tsxState } from './tsx-open';
import { pickTsx } from './tsx-picked';
import { reveal, revealAttribute } from './tsx-opened';
import { byName, focusParam, params, shown } from './params';
import { mappedValue, readMap } from '../../core/tsx-mapping.ts';
import { mappingInputValue } from './mapping-value';

const label = 'text-(length:--type-label-medium) text-foreground';
const tree = () => tsxOpen()!.tree;
const leaf = (path: string) => path.split('/').at(-1)!;
const traced = scoped<{ file: string; layer: string; attr: string } | null>(null);
export function locateEndpoint(e: Dependency['to']) {
  traced.set({ file: tsxOpen()!.path, layer: e.layer, attr: e.attr });
  const node = leaf(e.path);
  const parent = findElement(tree(), e.layer);
  const inner = 'el' in parent && node !== e.layer ? parent.el.children.find((c) => c.id === node) : undefined;
  if ('el' in parent && inner && isWired(parent.el.tag, inner)) {
    pickTsx({ kind: 'node', layer: e.layer, node });
    reveal(e.layer, node);
  } else {
    pickTsx({ kind: 'layer', layer: e.layer });
    revealAttribute(e.layer);
  }
  focusParam(e.path.split('/').slice(1).join('/') + '/' + e.attr);
}
export function LayoutInputs(props: { el: TsxEl; from?: string; close?: () => void }) {
  const inputs = () =>
    Object.entries(tree().definitions?.[props.el.tag]?.inputs ?? {})
      .filter(([, d]) => d.type === 'layout')
      .map(([key]) => key);
  return (
    <Each of={inputs()} key={(k) => k}>
      {(k) => {
        const src = () => props.el.attrs[k()] ?? null;
        const current = () => valueOf(src() ?? '');
        const bound = () => {
          const v = current();
          return v.kind === 'ref' && !v.list ? v.ids[0] : undefined;
        };
        const choices = () => layoutTargets(tree(), props.el.id, k()).filter((t) => !props.from || t.title.split(' / ')[0] === props.from);
        const set = (id: string) => {
          props.close?.();
          void editTsx({
            set: { guard: 'layout', element: props.el.id, attr: k(), expected: src(), value: id ? sourceOf({ kind: 'ref', ids: [id], list: false }) : null },
          });
        };
        return (
          <View class="flex-row items-center gap-(--space-1)">
            <Text class={label}>{k()}</Text>
            <If when={!src() || bound()} else={<Text class={label}>{tr('graph.keep')}</Text>}>
              <Picker
                size="sm"
                label={k()}
                testID={'graph-layout-' + props.el.id + '-' + k()}
                value={bound() ?? ''}
                placeholder={bound()}
                items={[{ value: '', title: tr('graph.comp_none') }, ...choices()]}
                onChange={set}
              />
              <If when={bound()}>
                <Button size="sm" variant="text" label={tr('graph.detach')} testID={'graph-clear-' + k()} onPress={() => set('')} />
              </If>
            </If>
          </View>
        );
      }}
    </Each>
  );
}

export function InstanceGraph(props: { el: TsxEl; def: Definition; back: () => void }) {
  const graph = computed(() => layerGraph(props.def.root, null));
  const selected = signal('');
  const editing = signal(false);
  const field = signal('');
  const draft = signal('');
  const base = signal('');
  const node = () => props.def.root.children.find((n) => n.id === selected()) ?? props.def.root;
  const line = () => props.def.lines.find((l) => l.path.at(-1) === node().id);
  const sourceOpen = signal(false);
  const excerpt = () => {
    const l = line();
    if (!l) return '';
    const [start, end] = l.attrs[field()] ?? [l.from, l.to];
    return props.def.source
      .split('\n')
      .slice(start - 1, end)
      .map((s, i) => i + start + '  ' + s)
      .join('\n');
  };
  const fields = () => Object.keys(node().attrs).filter((k) => !['id', 'in', 'of', 'map'].includes(k));
  const choose = (k: string) => {
    field.set(k);
    draft.set(node().attrs[k] ?? '');
    base.set(props.def.revision);
  };
  const select = (id: string) => {
    selected.set(id);
    editing.set(false);
    choose(fields()[0] ?? '');
  };
  const save = async () => {
    if (
      await editTsx({
        set: { guard: 'definition', instance: props.el.id, expected: base(), element: props.def.root.id + '/' + node().id, attr: field(), value: draft() },
      })
    )
      editing.set(false);
  };
  const jump = traced();
  const input = signal(
    jump && jump.file === tsxOpen()!.path && jump.layer === props.el.id && props.def.inputs[jump.attr]
      ? jump.attr
      : (Object.keys(props.def.inputs).find((k) => valueOf(props.el.attrs[k] ?? '').kind === 'keys') ?? ''),
  );
  const attrs = () => instanceAttrs(props.el, tree());
  const keys = () => Object.keys(props.def.inputs);
  const current = () => input() || keys()[0] || '';
  const val = () => {
    const x = byName().get(props.el.id + '/' + current());
    const src = attrs()[current()];
    const map = src && readMap(src);
    if (map) {
      const n = mappedValue(map, mappingInputValue(map));
      if (Number.isFinite(n)) return String(Number(n.toFixed(3)));
    }
    return x && params() ? String(shown(params()!, x)) : (attrs()[current()] ?? '—');
  };
  const boxes = () => graph().boxes;
  const places = computed(() => {
    const xs = [...new Set(boxes().map((b) => b.x))].sort((a, b) => a - b);
    return boxes().map((b) => ({
      id: b.id,
      tag: props.def.root.children.find((c) => c.id === b.id)?.tag,
      x: 12 + xs.indexOf(b.x) * 180,
      y: 12 + boxes().filter((z) => z.x === b.x && z.y < b.y).length * 62,
    }));
  });
  const height = () => Math.max(70, ...places().map((b) => b.y + 56));
  const width = () => Math.max(240, ...places().map((b) => b.x + 150));
  return (
    <View class="flex-1 gap-(--space-1) px-(--space-2)" testID="graph-instance">
      <View class="flex-row items-center gap-(--space-2)">
        <Button variant="tonal" size="sm" label={tree().root[0]!.id} onPress={props.back} testID="graph-crumb-comp" />
        <Button
          variant="text"
          size="sm"
          label={props.el.id + ' · ' + props.el.tag}
          onPress={() => {
            revealAttribute(props.el.id);
            select('');
          }}
          testID="graph-caller"
        />
        <Button
          variant="text"
          size="sm"
          testID="graph-def-location"
          label={'› ' + props.def.root.id + '   ' + props.def.file + ':' + (line()?.attrs[field()]?.[0] ?? line()?.from ?? 1)}
          onPress={() => sourceOpen.set(!sourceOpen())}
        />
        <LayoutInputs el={props.el} />
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Text class={label}>{tr('graph.ports')}</Text>
        <Picker
          size="sm"
          testID="graph-instance-input"
          label={props.el.id}
          value={current()}
          items={keys().map((value) => ({ value, title: value }))}
          onChange={(k) => {
            input.set(k);
            revealAttribute(props.el.id);
            focusParam(props.el.id + '/' + k);
          }}
        />
        <Text class={label}>{val()}</Text>
        <If when={selected()}>
          <Text class={label}>{node().id}</Text>
          <Picker
            size="sm"
            value={field()}
            items={fields().map((value) => ({ value, title: value }))}
            label={node().id}
            onChange={choose}
            testID="graph-node-field"
          />
          <If when={!editing() && field()}>
            <Text class={label}>{(node().attrs[field()] ?? '').slice(0, 32)}</Text>
            <If when={/^(components|compositions)\//.test(props.def.file)}>
              <Button
                size="sm"
                variant="tonal"
                label={tr('graph.shared')}
                onPress={() => {
                  choose(field());
                  editing.set(true);
                }}
                testID="graph-edit-definition"
              />
            </If>
          </If>
        </If>
      </View>
      <If when={sourceOpen()}>
        <Scroll class="max-h-28">
          <Text class="font-mono text-(length:--type-label-small) text-foreground">{excerpt()}</Text>
        </Scroll>
      </If>
      <If when={editing()}>
        <View class="flex-row items-center gap-(--space-2)">
          <Text class={label}>{tr('graph.all') + ' · ' + props.def.callers.join(', ')}</Text>
          <View class="flex-1">
            <TextField label={field()} value={draft()} selectTextOnFocus onChange={(v) => draft.set(v)} testID="graph-def-source" />
          </View>
          <Button size="sm" label={tr('graph.apply')} onPress={() => void save()} testID="graph-def-apply" />
          <Button variant="text" size="sm" label={tr('graph.comp_cancel')} onPress={() => editing.set(false)} />
        </View>
      </If>
      <If when={tsxState().refused}>
        <Text class="text-destructive">{tsxState().refused}</Text>
      </If>
      <Scroll class="flex-1">
        <Scroll horizontal>
          <View style={{ width: width(), height: height() }}>
            <Canvas
              style={{ width: width(), height: height() }}
              draw={(cx) => {
                cx.strokeStyle = token('primary') as string;
                cx.lineWidth = 2;
                for (const w of graph().wires) {
                  const a = places().find((b) => b.id === w.from),
                    b = places().find((b) => b.id === w.to);
                  if (!a || !b) continue;
                  cx.beginPath();
                  cx.moveTo(a.x + 132, a.y + 22);
                  cx.bezierCurveTo(a.x + 158, a.y + 22, b.x - 26, b.y + 22, b.x, b.y + 22);
                  cx.stroke();
                }
              }}
            />
            <Each of={places()} key={(b) => b.id}>
              {(b) => (
                <View
                  style={{ position: 'absolute', left: b().x, top: b().y, width: 132, height: 44 }}
                  class={selected() === b().id ? 'rounded-(--radius) bg-primary-container' : 'rounded-(--radius) bg-surface-container-high'}
                  role="button"
                  onPress={() => select(b().id)}
                  testID={'graph-inside-' + b().id}
                >
                  <Text class={'px-(--space-2) pt-(--space-1) ' + label}>{b().id}</Text>
                  <Text class="px-(--space-2) text-(length:--type-label-small) text-muted-foreground">{b().tag}</Text>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </Scroll>
    </View>
  );
}
