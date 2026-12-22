// The Camera layer's two property groups in the preview tab. The shared row keeps the same key and reference actions.
import { numberPrecision } from '../../core/number-precision.ts';
import { holdTsx, setTsx } from './held-tsx';
import { type JSX, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { Segmented } from '../ui/tabs';
import { Button } from '../ui/button';
import { NumberField } from '../ui/scrub';
import { editTsx, tsxFormat, tsxState } from './tsx-open';
import { lensPx, optics, orientationEdit, type Facing } from './tsx-transform-3d';
import { CameraFocus } from './camera-focus';
import { handDraft } from './hand-draft';
import { CameraFollow } from './camera-follow';

export function showSection(next: Set<string>, id: string, attr: string) {
  if (!tsxState().tree?.root[0]?.children.some((c) => c.id === id && c.tag === 'Camera')) return;
  next.delete('@keys/' + id);
  if (optics.has(attr)) next.delete('@lens/' + id);
  else next.add('@transform/' + id);
}

type Values = {
  node: TsxEl;
  names: string[];
  sources: Record<string, string>;
  opened: () => ReadonlySet<string>;
  toggle: (key: string) => void;
  row: (p: { last: boolean; tag: string; layer: string; node: string; name: string; src: string }) => JSX.Element;
};
export function CameraValues(props: Values) {
  return (
    <View>
      <CameraGroup {...props} lens={false} />
      <CameraGroup {...props} lens={true} />
    </View>
  );
}
function CameraGroup(props: Values & { lens: boolean }) {
  const ValueRow = props.row;
  const key = (props.lens ? '@lens/' : '@transform/') + props.node.id;
  const expanded = () => props.opened().has(key) !== props.lens;
  const names = () =>
    props.names.filter(
      (n) =>
        optics.has(n) === props.lens &&
        !['parent', 'off', 'solo', 'locked', 'motionBlurOff', 'label', 'orient', 'focusOn', 'follow', 'followSpring'].includes(n) &&
        // while it follows a layer the distance is the engine's (shown under 对焦目标); a row would read the lens and write a conflict
        !(n === 'focusDistance' && props.node.attrs.focusOn !== undefined),
    );
  return (
    <View>
      <View class="flex-row ml-(--space-4)">
        <Button
          variant="text"
          label={props.lens ? tr('timeline.camera_lens') : tr('timeline.camera_transform')}
          icon={expanded() ? 'chevron-down' : 'chevron-right'}
          onPress={() => props.toggle(key)}
          testID={`camera-${props.lens ? 'lens' : 'transform'}-${props.node.id}`}
        />
      </View>
      <If when={expanded()}>
        <If when={!props.lens} else={<CameraFocus node={props.node} />}>
          <CameraOrientation node={props.node} />
          <CameraFollow node={props.node} />
        </If>
        <Each of={names().map((name) => ({ name, src: props.sources[name]! }))} key={(x) => x.name + '=' + x.src}>
          {(x: () => { name: string; src: string }) => (
            <View>
              <ValueRow last={names().at(-1) === x().name} tag="Camera" layer="" node={props.node.id} name={x().name} src={x().src} />
              <If when={x().name === 'lens' || x().name === 'aperture'}>
                <LensUnits node={props.node} name={x().name} src={x().src} />
              </If>
            </View>
          )}
        </Each>
      </If>
    </View>
  );
}

function CameraOrientation(props: { node: TsxEl }) {
  const mode = (): Facing => (props.node.attrs.orient !== undefined ? 'path' : props.node.attrs.target !== undefined ? 'target' : 'manual');
  const choose = (next: Facing) => {
    const size = tsxFormat();
    if (!size) return;
    const sets = orientationEdit(props.node.id, mode(), next, size.width, size.height);
    if (sets.length) void editTsx({ sets });
  };
  return (
    <View class="flex-row flex-wrap items-center justify-between gap-(--space-1) ml-(--space-4)">
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground">
        {mode() === 'manual' ? tr('timeline.camera_manual') : mode() === 'target' ? tr('timeline.camera_aim') : tr('timeline.camera_path')}
      </Text>
      <Segmented
        value={mode()}
        items={[
          { value: 'manual', label: tr('timeline.camera_manual'), icon: 'rotate-3d' },
          { value: 'target', label: tr('timeline.camera_aim'), icon: 'crosshair' },
          { value: 'path', label: tr('timeline.camera_path'), icon: 'spline' },
        ]}
        onChange={choose}
        testID={'camera-orient-' + props.node.id}
      />
    </View>
  );
}

// Alternate units are views of a literal. Keyframes and expressions stay in their original editor.
function LensUnits(props: { node: TsxEl; name: string; src: string }) {
  const width = () => tsxFormat()?.width ?? 1920;
  const px = () => lensPx(props.node.attrs.lens, width());
  const aperture = () => lensPx(props.src, width());
  const target = () => ({
    layer: '',
    node: props.node.id,
    attr: props.name,
    read: () => aperture(),
    source: (n: unknown) => '{' + Number(Number(n).toFixed(6)) + '}',
  });
  const unit = (label: string, value: number, convert: (n: number) => number) => {
    const draft = signal<number | null>(null);
    const hand = handDraft(draft.set);
    return (
      <View class="flex-row items-center gap-(--space-1)">
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{label}</Text>
        <NumberField
          value={draft() ?? value}
          shown={draft() === null && !value ? '—' : undefined}
          min={0.01}
          max={label === '°' ? 179.99 : 100000}
          step={0.01}
          decimals={numberPrecision(label === '°' ? 'angle' : 'lens').decimals}
          onChange={(n) => {
            hand.move(n);
            if (n > 0) holdTsx(target(), convert(n));
          }}
          onEnd={(n) => {
            hand.move(n);
            hand.release(n > 0 ? setTsx(target(), convert(n)) : Promise.resolve());
          }}
          label={label}
          testID={`camera-${props.node.id}-${label}`}
        />
      </View>
    );
  };
  return (
    <If when={px() !== null && aperture() !== null}>
      <View class="flex-row flex-wrap items-center ml-(--space-8) gap-(--space-2)">
        {props.name === 'lens' ? (
          <>
            {valueOf(props.src).kind === 'text' ? unit('px', px()!, (n) => n) : unit('mm', (px()! * 36) / width(), (n) => (width() * n) / 36)}
            {unit('°', px() ? (360 / Math.PI) * Math.atan(width() / (2 * px()!)) : 0, (n) => width() / (2 * Math.tan((n * Math.PI) / 360)))}
          </>
        ) : px() ? (
          unit('f/', aperture() ? px()! / aperture()! : 0, (n) => px()! / n)
        ) : null}
      </View>
    </If>
  );
}
