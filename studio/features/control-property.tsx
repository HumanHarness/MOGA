import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { NumberField, Slider } from '../ui/scrub';
import { Button, IconButton } from '../ui/button';
import { PropertyRow } from './param-rows';
import { byName, focusParam, params } from './params';
import { traceControl } from './trace-state';
import type { PadTarget } from '../../core/tool-panel.ts';

export type RecordingOptions = { expanded: boolean; toggle: () => void };

export function ControlProperty(props: {
  element: string;
  title?: string;
  at: PadTarget;
  position: number;
  move: (x: number) => void;
  canKey: boolean;
  keyHere: () => void;
  busy: boolean;
  options: RecordingOptions;
}) {
  const name = () => props.element + '/value';
  const x = () => byName().get(name());
  const title = () => x()?.label ?? props.title ?? props.element;
  const axis = () => props.at.axes[0]!;
  const span = () => axis().high - axis().low;
  const set = (value: number) => props.move((value - axis().low) / span());
  const value = () => axis().low + props.position * span();
  return (
    <View class="gap-(--space-1)">
      <PropertyRow
        field="number"
        keyBelow
        p={params() ?? undefined}
        x={x()}
        label={title()}
        id={'control-' + name()}
        focusId={'control-' + name() + '-focus'}
        focus={() => focusParam(name())}
      >
        <NumberField
          label={title()}
          min={axis().low}
          max={axis().high}
          step={props.at.binding!.step * span()}
          value={value()}
          onChange={set}
          onEnd={set}
          onSet={set}
          testID={'control-number-' + props.element}
        />
      </PropertyRow>
      <View class="flex-row items-center gap-(--space-1) px-(--space-2)">
        <Slider
          size="sm"
          min={0}
          max={1}
          step={props.at.binding!.step}
          label={title()}
          value={props.position}
          onChange={props.move}
          onEnd={props.move}
          testID={'control-slider-' + props.element}
        />
        <IconButton
          icon="diamond-plus"
          label={tr('preview.tsx_key_here')}
          size="sm"
          disabled={!props.canKey || props.busy}
          onPress={props.keyHere}
          testID={'control-key-' + props.element}
        />
      </View>
      <View class="flex-row flex-wrap items-center justify-between">
        <Button
          variant="text"
          size="sm"
          icon="workflow"
          label={tr('graph.trace')}
          testID={'control-trace-' + props.element}
          onPress={() => traceControl(props.element)}
        />
        <Button
          variant="text"
          size="sm"
          icon={props.options.expanded ? 'chevron-up' : 'chevron-down'}
          label={tr('toolpad.record')}
          disabled={props.busy}
          testID={'control-options-' + props.element}
          onPress={props.options.toggle}
        />
      </View>
    </View>
  );
}
