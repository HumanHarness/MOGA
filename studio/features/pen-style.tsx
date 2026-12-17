import { signal, Text, token, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { textSource, valueOf } from '../../core/tsx-values.ts';
import { scoped, scopedComputed } from '../scope';
import { composition } from '../store';
import { Hint } from '../ui/button';
import { ColorValue } from '../ui/color';
import { NumberField } from '../ui/scrub';
import { Switch } from '../ui/switch';
import { colorOf, tokenTitle } from './choices';
import { holdTsx, setTsx, tsxDraft, type TsxValueAt } from './held-tsx';
import { pathPick } from './pen-gesture';
import { pickedPath } from './pen-target';
import { canDraw, drawingPath, penStyle } from './pen-tool';
import { cameraTool } from './preview-pick';
import { editTsx, tsxOpen } from './tsx-open';

type Paint = 'fill' | 'stroke';
type Attr = Paint | 'strokeWidth';
const lastDisabled = scoped<Partial<Record<Paint, { id: string; color: string }>>>({});

const selected = scopedComputed(() => {
  const open = tsxOpen(),
    pick = pathPick();
  if (!open || !pick || drawingPath()) return null;
  const path = pickedPath(open.tree, pick);
  if (!path) return null;
  const { root, layer, node } = path;
  const parent = layer === node ? '' : layer.id;
  const element = [root.id, parent, node.id].filter(Boolean).join('/');
  return { element, layer: parent, node: node.id, attrs: node.attrs };
});

function read(src?: string) {
  if (!src) return undefined;
  const v = valueOf(src);
  if (v.kind === 'color') return v.color;
  if (v.kind === 'text') return v.text;
  if (v.kind === 'number') return v.n;
  return null;
}
function at(attr: Attr): TsxValueAt {
  const p = selected()!;
  return { layer: p.layer, node: p.node, attr, read, source: (v) => (typeof v === 'number' ? '{' + v + '}' : textSource(String(v))) };
}
function value(attr: Attr) {
  const p = selected();
  if (!p) return penStyle()[attr];
  return tsxDraft(at(attr)) ?? read(p.attrs[attr]);
}
function change(attr: Attr, v: string | number, end: boolean) {
  if (!selected()) penStyle.update((s) => ({ ...s, [attr]: v }));
  else if (end) void setTsx(at(attr), v);
  else holdTsx(at(attr), v);
}
const enabled = (attr: Paint) => (selected() ? selected()!.attrs[attr] !== undefined : attr === 'fill' ? penStyle().fillOn : penStyle().strokeOn);
const color = (attr: Paint) => String(value(attr) ?? penStyle()[attr]);
const resolved = (attr: Paint) => {
  const c = color(attr);
  const css = colorOf(c, composition());
  if (css !== 'transparent') return css;
  if (c === '{md.sys.color.primary-container}') return token('primary-container') as string;
  if (c === '{md.sys.color.primary}') return token('primary') as string;
  return css;
};
const label = (attr: Paint) => tr(attr === 'fill' ? 'attr.fill' : 'attr.stroke');

function PaintRow(props: { attr: Paint }) {
  const attr = props.attr;
  const other = attr === 'fill' ? 'stroke' : 'fill';
  function toggle(on: boolean) {
    const p = selected();
    if (!p) {
      penStyle.update((s) => ({ ...s, [attr === 'fill' ? 'fillOn' : 'strokeOn']: on }));
      return;
    }
    const id = JSON.stringify([tsxOpen()?.path, p.element]);
    if (!on) lastDisabled.update((prev) => ({ ...prev, [attr]: { id, color: color(attr) } }));
    const saved = lastDisabled()[attr];
    const c = saved?.id === id ? saved.color : penStyle()[attr];
    const set = { element: p.element, attr, value: on ? textSource(c) : null };
    if (on && attr === 'stroke' && (!p.attrs.strokeWidth || read(p.attrs.strokeWidth) === 0)) {
      void editTsx({ sets: [set, { element: p.element, attr: 'strokeWidth', value: '{' + penStyle().strokeWidth + '}' }] });
    } else void editTsx({ set });
  }
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class="w-16 text-(length:--type-label-large) text-foreground">{label(attr)}</Text>
      <View class="min-w-0 flex-1 flex-row items-center">
        <If when={enabled(attr) && typeof value(attr) === 'string'}>
          <ColorValue
            value={color(attr)}
            color={resolved(attr)}
            title={color(attr).startsWith('{') ? tokenTitle(color(attr)) : color(attr)}
            presets={[]}
            label={label(attr)}
            testID={'pen-' + attr + '-color'}
            onMove={(c) => change(attr, c, false)}
            onChange={(c) => change(attr, c, true)}
          />
        </If>
        <If when={value(attr) === null}>
          <Text class="text-(length:--type-label-small) text-muted-foreground">{tr('preview.pen_controlled')}</Text>
        </If>
      </View>
      <Switch
        label={label(attr)}
        testID={'pen-' + attr + '-toggle'}
        checked={enabled(attr)}
        disabled={value(attr) === null || (enabled(attr) && !enabled(other))}
        onChange={toggle}
      />
    </View>
  );
}

function PaintPanel() {
  return (
    <View class="gap-(--space-3)" testID="pen-style-panel">
      <Text class="text-(length:--type-label-large) font-medium text-foreground">{selected()?.node ?? tr('preview.pen_defaults')}</Text>
      <PaintRow attr="fill" />
      <PaintRow attr="stroke" />
      <If when={enabled('stroke')}>
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="flex-1 text-(length:--type-label-large) text-foreground">{tr('attr.stroke_width')}</Text>
          <If when={value('strokeWidth') !== null}>
            <NumberField
              value={Number(value('strokeWidth') ?? 0)}
              min={0.1}
              max={10000}
              step={0.1}
              decimals={2}
              label={tr('attr.stroke_width')}
              testID="pen-stroke-width"
              onChange={(n) => change('strokeWidth', n, false)}
              onEnd={(n) => change('strokeWidth', n, true)}
            />
            <Text class="text-(length:--type-label-small) text-muted-foreground">px</Text>
          </If>
          <If when={value('strokeWidth') === null}>
            <Text class="text-(length:--type-label-small) text-muted-foreground">{tr('preview.pen_controlled')}</Text>
          </If>
        </View>
      </If>
      <If when={!selected()}>
        <Text class="text-(length:--type-body-small) text-muted-foreground">{tr('preview.pen_open')}</Text>
      </If>
    </View>
  );
}

export function PenStyleButton() {
  const open = signal(false);
  const title = () => tr('attr.fill') + ' / ' + tr('attr.stroke');
  return (
    <If when={canDraw() && (cameraTool() === 'pen' || (cameraTool() === 'select' && !!selected()))}>
      <Popover
        open={open()}
        onOpenChange={(e) => open.set(e.open)}
        placement="bottom"
        align="end"
        offset={6}
        popupClass="w-80 rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
        trigger={
          <View
            class="h-9 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-secondary-container px-(--space-3)"
            testID="pen-style"
            accessibilityLabel={title()}
            tooltip={<Hint off={open()}>{title()}</Hint>}
          >
            <View class="size-4 rounded-(--radius-xs)" style={{ backgroundColor: enabled('fill') ? resolved('fill') : 'transparent' }} />
            <View
              class="size-4 items-center justify-center rounded-(--radius-full)"
              style={{ backgroundColor: enabled('stroke') ? resolved('stroke') : 'transparent' }}
            >
              <View class="size-2 rounded-(--radius-full) bg-secondary-container" />
            </View>
            <If when={enabled('stroke') && value('strokeWidth') !== null}>
              <Text class="text-(length:--type-label-small) text-on-secondary-container">{String(value('strokeWidth') ?? 0)} px</Text>
            </If>
          </View>
        }
      >
        <PaintPanel />
      </Popover>
    </If>
  );
}
