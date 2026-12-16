import { valuesAt } from './stage-values';
import { View, Text, Canvas, Scroll, computed, signal, token, type ViewRef, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { inContent } from '../ui/zoom';
import { playhead } from '../store';
import { here } from '../scope';
import { editTsx, tsxOpen, tsxState } from './tsx-open';
import { NewControl, RigField, rigLabel, rigFocus, showRig } from './rig-field';
import { viewOnlyNow } from './read-only';
import { showMapping } from './graph-focus';
import { rigControls, instanceAttrs, trackKind, type RigControl } from '../../core/tsx-inputs.ts';
import { readMap } from '../../core/tsx-mapping.ts';
import { reads } from '../../core/tsx-dependencies.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';

const small = 'text-(length:--type-label-medium) text-muted-foreground';
const label = 'text-(length:--type-label-large) font-medium text-foreground';
const card = 'rounded-(--radius-lg) bg-surface-container';
const row = 36,
  left = 342,
  right = 264;
type Port = { element: string; attr: string; src: string; expected: string | null; kind: string; locked: boolean; refs: ReturnType<typeof reads> };
const key = (p: Port) => p.element + '.' + p.attr;
const call = (id: string, name: string) => 'prop("' + id + '", "' + name + '")';
function inputs(tree: TsxTree, rig: TsxEl) {
  const list: Port[] = [];
  function visit(el: TsxEl, path: string) {
    const all = instanceAttrs(el, tree);
    const inputs = tree.definitions?.[el.tag]?.inputs ?? {};
    for (const [attr, src] of Object.entries(all).sort(([a], [b]) => Number(b in inputs) - Number(a in inputs))) {
      const refs = reads(src).filter((r) => r.call === 'prop');
      const kind = tree.definitions?.[el.tag]?.inputs[attr]?.type ?? trackKind(tree, el, attr, src) ?? (refs.length ? 'number' : undefined);
      if (!kind || ['layout', 'list'].includes(kind)) continue;
      const v = valueOf(src);
      list.push({ element: path, attr, src, expected: el.attrs[attr] ?? null, refs, kind, locked: v.kind === 'keys' || (v.kind === 'source' && !refs.length) });
    }
    for (const child of el.children) visit(child, path + '/' + child.id);
  }
  const roots = tree.root[0]!.children;
  for (const el of roots.slice(roots.indexOf(rig) + 1)) visit(el, el.id);
  return list;
}
export function RigGraph() {
  const tree = () => tsxOpen()!.tree;
  const rigs = computed(() => tree().root[0]!.children.filter((e) => e.tag === 'Null' && !e.attrs.start && !e.attrs.duration));
  const el = computed(() => rigs().find((e) => e.id === rigFocus()?.id) ?? rigs().find((e) => e.attrs.controls) ?? rigs()[0]);
  const adding = signal(false);
  return (
    <View class="flex-1 px-(--space-3)" testID="rig-graph">
      <View class="flex-row items-center gap-(--space-2)">
        <If when={el()}>
          <Picker
            size="sm"
            label={tr('graph.controls')}
            value={el()?.id ?? null}
            items={rigs().map((r) => ({ value: r.id, title: r.id }))}
            onChange={(id) => showRig(id)}
            testID="rig-picker"
          />
        </If>
        <If
          when={adding() || !el()}
          else={<Button size="sm" icon="plus" variant="text" label={tr('graph.controls')} onPress={() => adding.set(true)} testID="rig-add" />}
        >
          <NewControl
            el={el()}
            done={() => {
              adding.set(false);
              if (!el()) rigFocus.set(null);
            }}
          />
        </If>
        <View class="flex-1" />
        <IconButton size="sm" icon="x" label={tr('graph.comp_cancel')} onPress={() => rigFocus.set(null)} testID="rig-close" />
      </View>
      <If when={tsxState().refused}>
        <Text class="text-destructive">{tsxState().refused}</Text>
      </If>
      <Each of={el() ? [el()!] : []} key={(r) => r.id}>
        {(r) => <Board rig={r()} />}
      </Each>
    </View>
  );
}
function Board(p: { rig: TsxEl }) {
  const tree = () => tsxOpen()!.tree;
  const rig = () => p.rig.id;
  const names = computed(() => Object.entries(rigControls(p.rig)).map(([name, d], i) => ({ name, d, i })));
  const all = computed(() => inputs(tree(), p.rig));
  const pinned = signal<string[]>([]);
  const ports = computed(() => {
    const seen = new Map<string, number>();
    return all().filter((t) => {
      const n = seen.get(t.element) ?? 0;
      if (t.expected !== null) seen.set(t.element, n + 1);
      return pinned().includes(key(t)) || t.refs.length || (t.expected !== null && n < 4);
    });
  });
  // Ask the stage once for the values on the visible wires. Never evaluate project source here.
  const samples = signal<{ revision: number; t: number; values: Record<string, unknown> } | null>(null);
  let last: { revision: number; t: number } | undefined;
  const win = here();
  function ask(revision: number, t: number) {
    if (last?.revision === revision && last.t === t) return;
    const request = (last = { revision, t });
    if (!tsxOpen() || tsxState().revision !== revision) return;
    const wants = ports()
      .filter((p) => p.refs.length)
      .map((p) => ({ id: p.element.split('/').at(-1)!, attr: p.attr }));
    if (wants.length)
      void valuesAt(wants, t).then((values) =>
        win.run(() => {
          if (request === last) samples.set({ revision, t, values: values ?? {} });
        }),
      );
  }
  function shown(t: Port) {
    if (t.locked) return valueOf(t.src).kind === 'keys' ? '◆' : 'fx';
    if (!t.refs.length) return t.src.replace(/^[{"]|[}"]$/g, '').slice(0, 12);
    const revision = tsxState().revision,
      time = playhead(),
      sample = samples();
    if (!sample || sample.revision !== revision || sample.t !== time) {
      queueMicrotask(() => win.run(() => ask(revision, time)));
      return '↗';
    }
    const v = sample.values[t.element.split('/').at(-1)! + '/' + t.attr];
    return typeof v === 'number' ? String(+v.toFixed(2)) : typeof v === 'string' || typeof v === 'boolean' ? String(v).slice(0, 12) : '↗';
  }
  const match = (t: Port, r: string) => t.refs.some((x) => x.id === rig() && x.attr.split('.')[0] === r);
  const width = signal(900);
  const w = () => Math.max(800, Math.min(1060, width()));
  const end = () => w() - right;
  const height = () => Math.max(names().length, ports().length, 1) * row;
  const chosen = signal('');
  const axis = signal<Record<string, string>>({});
  const attr = (n: string) =>
    n +
    (axis()[n] ??
      (names()
        .find((r) => r.name === n)
        ?.d.type.startsWith('point')
        ? '.x'
        : ''));
  const hover = signal<{ x: number; y: number } | null>(null);
  const edit = signal<Port | null>(null);
  const body = signal('');
  const why = signal('');
  const dragTo = () => {
    const h = hover();
    return h && h.x >= end() - 12 && h.x <= w() + 12 ? ports()[Math.floor(h.y / row)] : undefined;
  };
  function editor(t: Port) {
    edit.set(t);
    why.set('');
    body.set(t.refs.length ? t.src.slice(1, -1).replace(/^\s*(?:\(t\)|t)\s*=>\s*/, '') : chosen() ? call(rig(), attr(chosen())) : '');
  }
  function connect(t: Port, name: string) {
    const kind = names().find((n) => n.name === name)?.d.type;
    if (!kind || viewOnlyNow()) return;
    if (t.locked) {
      why.set(tr('graph.keep'));
      return;
    }
    const a = attr(name);
    if (!compatible(t, kind)) {
      why.set(tr('graph.rig_mismatch'));
      return;
    }
    if (t.refs.length) {
      editor(t);
      if (t.kind === 'number' && !t.refs.some((r) => r.id === rig() && r.attr === a)) body.set('(' + body() + ') + ' + call(rig(), a));
      return;
    }
    why.set('');
    void editTsx({ link: { element: t.element, attr: t.attr, expected: t.expected, source: { element: rig(), attr: a } } });
  }
  function compatible(t: Port, k: string) {
    return (
      !t.locked &&
      (t.kind === k || (k.startsWith('point') && t.kind === 'number') || (['choice', 'element'].includes(k) && ['text', 'string', 'choice'].includes(t.kind)))
    );
  }
  const active = () => names().find((n) => n.name === chosen());
  function commit(t: Port, detach = false) {
    if (viewOnlyNow()) return;
    const w = here();
    void editTsx({ link: { element: t.element, attr: t.attr, expected: t.expected, ...(detach ? { detachAt: playhead() } : { expression: body() }) } }).then(
      (ok) => {
        if (ok) w.run(() => edit.set(null));
      },
    );
  }
  let surface: ViewRef | undefined;
  let x = 0,
    y = 0,
    gesture = 0;
  function hand(n: () => { name: string; i: number; d: RigControl }) {
    return (
      <View
        testID={'rig-port-' + n().name}
        class="flex-1 flex-row items-center gap-(--space-2) h-9"
        style={{ cursor: 'crosshair' }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: GestureResponderEvent) => {
          chosen.set(n().name);
          why.set('');
          const a = inContent(e);
          x = a.pageX - e.locationX - 12;
          y = a.pageY - e.locationY - n().i * row;
          const id = ++gesture;
          void surface
            ?.measure()
            .then((m) => {
              if (m && id === gesture) {
                x = m.pagePosition.x;
                y = m.pagePosition.y;
              }
            })
            .catch(() => {});
        }}
        onResponderMove={(e: GestureResponderEvent) => {
          const a = inContent(e);
          hover.set({ x: a.pageX - x, y: a.pageY - y });
        }}
        onResponderRelease={(e: GestureResponderEvent) => {
          const a = inContent(e);
          hover.set({ x: a.pageX - x, y: a.pageY - y });
          const t = dragTo();
          if (t) connect(t, n().name);
          hover.set(null);
        }}
        onResponderTerminate={() => {
          hover.set(null);
        }}
      >
        <Text class={chosen() === n().name ? 'text-primary font-medium' : label}>{n().name}</Text>
        <Text class={small + ' truncate flex-1'}>{rigLabel(n().d.type)}</Text>
      </View>
    );
  }
  return (
    <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
      <If when={edit()}>
        {(target) => (
          <View class="flex-row items-center gap-(--space-2)" testID="rig-editor">
            <Text class={label}>{key(target())}</Text>
            <Picker
              size="sm"
              label={tr('graph.controls')}
              placeholder={tr('graph.controls')}
              value=""
              testID="rig-choose-source"
              items={names()
                .filter((n) => compatible(target(), n.d.type))
                .map((n) => ({ value: attr(n.name), title: rig() + '.' + attr(n.name) }))}
              onChange={(attr) => {
                if (viewOnlyNow()) return;
                const t = target();
                if (t.kind === 'number') body.set(call(rig(), attr));
                else {
                  const w = here();
                  void editTsx({ link: { element: t.element, attr: t.attr, expected: t.expected, source: { element: rig(), attr } } }).then((ok) => {
                    if (ok) w.run(() => edit.set(null));
                  });
                }
              }}
            />
            <If when={target().kind === 'number'}>
              <View class="flex-1">
                <TextField label="fx" value={body()} testID="rig-expression" onChange={(v) => body.set(v)} />
              </View>
              <If when={readMap(target().src) && target().src.includes(body())}>
                <Button size="sm" variant="tonal" label={tr('graph.mapping')} onPress={() => showMapping(target().element, target().attr)} testID="rig-range" />
              </If>
              <Button size="sm" label={tr('graph.apply')} disabled={viewOnlyNow() || !body().trim()} onPress={() => commit(target())} testID="rig-apply" />
            </If>
            <If when={target().refs.length}>
              <Button size="sm" variant="text" label={tr('graph.unlink')} onPress={() => commit(target(), true)} testID="rig-cut" />
            </If>
            <IconButton size="sm" icon="x" label={tr('graph.comp_cancel')} onPress={() => edit.set(null)} testID="rig-cancel" />
          </View>
        )}
      </If>
      <Scroll class="flex-1" contentClass="items-center grow justify-center">
        <Scroll horizontal style={{ maxWidth: w() }}>
          <View style={{ width: w() }}>
            <If when={!edit()}>
              <View class="flex-row items-center" style={{ height: row }}>
                <Text class={label} style={{ width: left }}>
                  {rig() + '   /   ' + tr('graph.controls')}
                </Text>
                <Text class={small + ' flex-1 truncate'}>{why() || tr('graph.rig_drag')}</Text>
                <View style={{ width: right }}>
                  <Picker
                    size="sm"
                    label={tr('graph.ports')}
                    value=""
                    placeholder={tr('graph.ports')}
                    items={all().map((t) => ({ value: key(t), title: key(t), disabled: t.locked }))}
                    onChange={(v) => {
                      if (!pinned().includes(v)) pinned.set([...pinned(), v]);
                      const t = all().find((p) => key(p) === v);
                      if (t) editor(t);
                    }}
                    testID="rig-ports"
                  />
                </View>
              </View>
            </If>
            <View
              ref={(r) => {
                surface = r;
              }}
              class="flex-row justify-between"
              style={{ height: height() }}
            >
              <Canvas
                class="absolute"
                style={{ width: w(), height: height(), pointerEvents: 'none' }}
                draw={(cx) => {
                  const line = (a: number, b: number, x: number, on: boolean) => {
                    cx.beginPath();
                    cx.moveTo(left, a);
                    cx.bezierCurveTo((x + left) / 2, a, (x + left) / 2, b, x, b);
                    cx.strokeStyle = token(on ? 'primary' : 'muted-foreground') as string;
                    cx.lineWidth = on ? 3 : 1.5;
                    cx.stroke();
                  };
                  for (const [j, t] of ports().entries())
                    for (const n of names())
                      if (match(t, n.name)) line((n.i + 0.5) * row, (j + 0.5) * row, end(), chosen() === n.name || key(t) === (edit() ? key(edit()!) : ''));
                  const h = hover(),
                    a = active();
                  if (h && a) line((a.i + 0.5) * row, h.y, h.x, true);
                }}
              />
              <View class={card + ' self-start'} style={{ width: left }}>
                <Each of={names()} key={(n) => n.name + n.d.type}>
                  {(n) => (
                    <View
                      class={'flex-row items-center pl-(--space-3) rounded-(--radius-sm) ' + (chosen() === n().name ? 'bg-secondary-container' : '')}
                      style={{ height: row }}
                    >
                      {hand(n)}
                      <RigField
                        axis={attr(n().name).slice(n().name.length)}
                        changeAxis={(v) => axis.set({ ...axis(), [n().name]: v })}
                        el={p.rig}
                        name={n().name}
                        control={n().d}
                        id={'rig-field-' + n().name}
                      />
                      <View class="rounded-(--radius-full) bg-primary" style={{ width: 10, height: 10 }} />
                    </View>
                  )}
                </Each>
              </View>
              <View class={card + ' self-start'} style={{ width: right }}>
                <Each of={ports()} key={(t) => key(t)}>
                  {(t) => (
                    <View class="flex-row items-center" style={{ height: row }}>
                      <If when={t().refs.length}>
                        <View class="absolute" style={{ right: right + 14 }}>
                          <Button
                            size="sm"
                            variant="tonal"
                            label={readMap(t().src) ? tr('graph.mapping') : t().kind === 'number' ? 'fx · ' + t().refs.length : tr('graph.source')}
                            testID={'rig-edge-' + key(t())}
                            onPress={() => editor(t())}
                          />
                        </View>
                      </If>
                      <Press
                        testID={'rig-target-' + key(t())}
                        class={
                          'flex-row items-center flex-1 h-9 rounded-(--radius-sm) gap-(--space-2) ' +
                          (dragTo() === t() || (edit() && key(edit()!) === key(t())) ? 'bg-secondary-container' : '')
                        }
                        onPress={() => (t().locked ? why.set(tr('graph.keep')) : editor(t()))}
                      >
                        <View
                          class={
                            active() && !compatible(t(), active()!.d.type)
                              ? 'rounded-(--radius-full) bg-muted-foreground'
                              : 'rounded-(--radius-full) bg-primary'
                          }
                          style={{ width: 10, height: 10 }}
                        />
                        <Text class={small}>{t().element}</Text>
                        <Text class={label + ' truncate flex-1'}>{t().attr}</Text>
                        <Text class={small + ' tabular-nums pr-(--space-3)'}>{shown(t())} </Text>
                      </Press>
                    </View>
                  )}
                </Each>
              </View>
            </View>
          </View>
        </Scroll>
      </Scroll>
    </View>
  );
}

export function ControlsButton(props: { layer: TsxEl | null }) {
  return (
    <Button
      size="sm"
      variant="text"
      label={tr('graph.controls')}
      testID="graph-controls"
      onPress={() => showRig(props.layer?.tag === 'Null' ? props.layer.id : '')}
    />
  );
}
