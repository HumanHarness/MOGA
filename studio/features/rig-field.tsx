import { type JSX, signal, Text, View } from 'nsh';
import { numberPrecision } from '../../core/number-precision.ts';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { ColorValue } from '../ui/color';
import { NumberField } from '../ui/scrub';
import { TextField } from '../ui/field';
import { controlTypes, rigControls, instanceAttrs, type RigControl } from '../../core/tsx-inputs.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { sourceOf, valueOf, valueAt, keyAt } from '../../core/tsx-values.ts';
import { tsxFps, tsxOpen, editTsx } from './tsx-open';
import { playhead, refresh, tell } from '../store';
import { here, scoped } from '../scope';
import { op } from '../api';
import { open } from '../panels';
import { holdTsx, setTsx, tsxDraft, type TsxValueAt } from './held-tsx';
import { viewOnlyNow } from './read-only';
import { errorWords } from './error-words';

export const rigFocus = scoped<{ file: string; id: string } | null>(null);
export function showRig(id: string) {
  const file = tsxOpen()?.path;
  if (file) {
    rigFocus.set({ file, id });
    open('graph');
  }
}
export function rigLabel(type: RigControl['type']) {
  return tr(`graph.rig_${type}` as const);
}
const ids = () => tsxOpen()?.tree.root[0]?.children.map((e) => e.id) ?? [];
export function RigField(p: { el: TsxEl; name: string; control: RigControl; id: string; axis?: string; changeAxis?: (v: string) => void }) {
  const raw = () => instanceAttrs(p.el)[p.name]!;
  const keyed = () => {
    const v = valueOf(raw(), tsxFps());
    return v.kind === 'keys' ? v : null;
  };
  const keys = () => keyed()?.stops ?? [];
  const at = () => {
    const fps = tsxFps();
    return Math.round(playhead() * fps) / fps;
  };
  const stop = () => keys().find((s) => Math.abs(s.at - at()) < 1e-6);
  const value = () => {
    const v = valueOf(raw(), tsxFps());
    if (v.kind === 'keys') return v.numeric ? valueAt(v.stops, at()) : (v.stops.filter((s) => s.at <= at()).at(-1)?.value ?? v.stops[0]?.value);
    if (v.kind === 'number') return v.n;
    if (v.kind === 'switch') return v.on;
    if (v.kind === 'text') return v.text;
    if (v.kind === 'color') return v.color;
    try {
      return JSON.parse(raw().slice(1, -1));
    } catch {
      return p.control.default;
    }
  };
  function source(n: RigControl['default'], toggle = false) {
    let next = typeof n === 'string' ? JSON.stringify(n) : '{' + JSON.stringify(n) + '}';
    if ((toggle || keys().length) && !Array.isArray(n)) {
      const stops = toggle && stop() ? keys().filter((s) => s !== stop() && Math.abs(s.at - at()) >= 1e-6) : keyAt(keys(), at(), n);
      if (stops.length) next = sourceOf({ kind: 'keys', stops, numeric: typeof n === 'number', frames: keyed()?.frames });
    }
    return next;
  }
  const control = (): TsxValueAt => ({
    layer: '',
    node: p.el.id,
    attr: p.name,
    read: value,
    source: (n) => source(n as RigControl['default']),
    guard: { expected: p.el.attrs[p.name] ?? null },
  });
  const shown = () => tsxDraft(control()) ?? value();
  const move = (v: unknown) => {
    if (!viewOnlyNow()) holdTsx(control(), v);
  };
  function set(n: RigControl['default']) {
    if (!viewOnlyNow()) void setTsx(control(), n);
  }
  function toggleKey() {
    if (viewOnlyNow()) return;
    const n = value();
    void editTsx({ set: { guard: 'control', element: p.el.id, attr: p.name, value: source(n, true), expected: p.el.attrs[p.name] ?? null } });
  }
  const kind = p.control.type;
  const number = (i: number) => {
    const change = (v: number) => (i < 0 ? v : (value() as number[]).map((n, k) => (k === i ? v : n)));
    return (
      <View class="flex-1">
        <NumberField
          label={i < 0 ? p.name : 'xyz'[i]!}
          value={Number(i < 0 ? shown() : (shown() as number[])[i])}
          min={p.control.min ?? -100000}
          max={p.control.max ?? 100000}
          step={0.1}
          decimals={numberPrecision(p.name, 0.1).decimals}
          testID={p.id + (i < 0 ? '' : i)}
          onChange={(v) => move(change(v))}
          onEnd={(v) => set(change(v))}
        />
      </View>
    );
  };
  const field = () => {
    switch (kind) {
      case 'number':
        return number(-1);
      case 'boolean':
        return <Switch testID={p.id} label={p.name} checked={!!value()} onChange={(v) => set(v)} />;
      case 'color':
        return (
          <ColorValue
            value={String(shown())}
            color={String(shown())}
            title={String(shown())}
            label={p.name}
            testID={p.id}
            presets={[]}
            onMove={move}
            onChange={(v) => set(v)}
          />
        );
      case 'point2':
      case 'point3':
        return <PointField {...p} draw={number} />;
      default:
        return (
          <Picker
            size="sm"
            label={p.name}
            testID={p.id}
            value={String(shown())}
            items={(kind === 'choice' ? (p.control.options ?? []) : ids().filter((id) => id !== p.el.id)).map((value) => ({ title: value, value }))}
            onChange={(v) => set(v)}
          />
        );
    }
  };
  return (
    <View class="flex-row items-center flex-1 justify-end">
      <If when={valueOf(raw()).kind === 'source' && !kind.startsWith('point')} else={field()}>
        <Text class="text-primary">fx</Text>
      </If>
      <If when={['number', 'boolean', 'color'].includes(kind) && valueOf(raw()).kind !== 'source'}>
        <IconButton
          size="sm"
          icon={stop() ? 'diamond-filled' : 'diamond-plus'}
          label={tr(stop() ? 'preview.params_key_remove' : 'preview.params_key_add')}
          testID={p.id + '-key'}
          onPress={toggleKey}
        />
      </If>
    </View>
  );
}
export function NewControl(p: { el?: TsxEl; done: () => void }) {
  const name = signal('');
  const type = signal<RigControl['type']>('number');
  const choices = signal('A, B');
  const options = () =>
    choices()
      .split(/[,，]/)
      .map((x) => x.trim())
      .filter(Boolean);
  const first = () => ids().find((id) => id !== p.el?.id);
  const valid = () =>
    /^[A-Za-z_]\w*$/.test(name()) &&
    (!p.el || !(name() in instanceAttrs(p.el))) &&
    (type() !== 'element' || !!first()) &&
    (type() !== 'choice' || options().length > 0);
  function add() {
    const w = here(),
      file = tsxOpen();
    if (!file || !valid() || viewOnlyNow()) return;
    const values = { number: 0, boolean: false, color: '{md.sys.color.primary}', point2: [0, 0], point3: [0, 0, 0], element: first(), choice: options()[0] };
    const controls = {
      ...(p.el ? rigControls(p.el) : {}),
      [name()]: { type: type(), id: name(), default: values[type()], ...(type() === 'choice' ? { options: options() } : {}) },
    };
    if (p.el)
      void editTsx({
        set: { guard: 'control', element: p.el.id, attr: 'controls', expected: p.el.attrs.controls ?? null, value: '{' + JSON.stringify(controls) + '}' },
      }).then((ok) => {
        if (ok) w.run(p.done);
      });
    else
      void op<{ element: string }>('add_null', { composition: file.path.slice(13, -4), controls }, w).then(
        async (r) => {
          await w.run(refresh);
          w.run(() => {
            showRig(r.element);
            p.done();
          });
        },
        (e) => w.run(() => tell(errorWords(e))),
      );
  }
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <View class="w-40">
        <TextField label={tr('graph.controls')} value={name()} onChange={(v) => name.set(v)} testID="rig-name" />
      </View>
      <Picker
        size="sm"
        label={tr('graph.controls')}
        value={type()}
        items={controlTypes.map((value) => ({ title: rigLabel(value), value }))}
        onChange={(v) => type.set(v as RigControl['type'])}
        testID="rig-type"
      />
      <If when={type() === 'choice'}>
        <View class="w-40">
          <TextField label={tr('graph.rig_choice')} value={choices()} onChange={(v) => choices.set(v)} />
        </View>
      </If>
      <Button size="sm" label={tr('graph.add')} onPress={add} disabled={!valid()} testID="rig-create" />
      <IconButton size="sm" label={tr('graph.comp_cancel')} icon="x" onPress={p.done} />
    </View>
  );
}

function PointField(p: { axis?: string; changeAxis?: (v: string) => void; control: RigControl; draw: (i: number) => JSX.Element; id: string }) {
  const local = signal('.x');
  const axis = () => p.axis || local();
  const axes = () => (p.control.type === 'point2' ? ['.x', '.y'] : ['.x', '.y', '.z']);
  function next() {
    const a = axes()[(axes().indexOf(axis()) + 1) % axes().length]!;
    if (p.changeAxis) p.changeAxis(a);
    else local.set(a);
  }
  return (
    <View class="flex-1 flex-row items-center">
      <Button size="sm" variant="tonal" label={axis().slice(1).toUpperCase()} onPress={next} testID={p.id + '-axis'} />
      <Each of={[axes().indexOf(axis())]} key={(i) => String(i)}>
        {(i) => p.draw(i())}
      </Each>
    </View>
  );
}
