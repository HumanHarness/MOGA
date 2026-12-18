// A colour value: a swatch and its name that opens a picker, the design system's colours as presets above (a press
// sets the token itself, so the colour follows the theme) and a colour of one's own below: a saturation and brightness
// area, hue and alpha sliders, the colour as text in hex, RGB, HSL or OKLCH, and the screen's eyedropper.
import { signal, Text, token, View } from 'nsh';
import { ColorArea, ColorEyeDropper, ColorField, ColorPicker, ColorSlider, ColorSwatch, Popover, type ColorFormat } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint } from './button';
import { Chip, ChipGroup } from './chip';
import { Icon } from './icon';

/** A colour of the design system: its token (the value set), the colour it is now and its name. */
export type ColorPreset = { value: string; color: string; title: string };

const FORMATS: { value: ColorFormat; label: string }[] = [
  { value: 'hex', label: 'HEX' },
  { value: 'rgb', label: 'RGB' },
  { value: 'hsl', label: 'HSL' },
  { value: 'oklch', label: 'OKLCH' },
];
const format = signal<ColorFormat>('hex');

export function ColorValue(props: {
  /** What is set: a token ({md.sys.color.primary}) or a colour of one's own (#7a5cff, rgba(…)). */
  value: string;
  /** The colour it is, a token resolved. */
  color: string;
  /** What it is called: a token's name, else the colour as written. */
  title: string;
  /** Keep the saved colour independent of the field's display format when the editor samples it. */
  outputFormat?: ColorFormat;
  presets: { title: string; items: ColorPreset[] }[];
  /** The colour set, once: a preset pressed, the picker let go (a drag on its area or sliders ended, a field left). */
  onChange: (value: string) => void;
  /** The colour while the picker is dragged: shown at once (on the stage too), never written. */
  onMove?: (value: string) => void;
  label: string;
  /** Under the picker: the colour kept as a new token of the project's, and the project's tokens opened. */
  onSave?: () => void;
  onManage?: () => void;
  words?: { save: string; manage: string };
  testID?: string;
}) {
  const open = signal(false);
  const swatch = (color: string, size = 'h-5 w-5') => (
    <ColorSwatch color={color} class={`${size} shrink-0 overflow-hidden rounded-(--radius-xs)`} checkerboardColor={token('muted-foreground')} />
  );
  return (
    <Popover
      open={open()}
      onOpenChange={(e) => open.set(e.open)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-72 gap-(--space-3) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          class="h-7 min-w-0 flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-xs) bg-muted px-(--space-2) hover:bg-surface-container-highest"
          accessibilityLabel={props.label}
          testID={props.testID}
        >
          {swatch(props.color)}
          <Text class="min-w-0 flex-1 truncate text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground">{props.title}</Text>
          <Icon name="chevron-down" size={16} tone="muted-foreground" />
        </View>
      }
    >
      <View class="gap-(--space-3)" testID={props.testID ? `${props.testID}-picker` : undefined}>
        {/* the design system's colours, by role: a press sets the token */}
        {props.presets.map((g) => (
          <View class="gap-(--space-1)">
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{g.title}</Text>
            <View class="flex-row flex-wrap gap-(--space-1)">
              {g.items.map((p) => (
                <ColorSwatch
                  color={p.color}
                  onPress={() => props.onChange(p.value)}
                  accessibilityLabel={p.title}
                  tooltip={<Hint>{p.title}</Hint>}
                  class="group h-6 w-6 items-center justify-center overflow-hidden rounded-(--radius-xs)"
                  testID={props.testID ? `${props.testID}-preset-${p.value}` : undefined}
                >
                  {props.value === p.value ? <Icon name="check" size={14} tone="foreground" /> : undefined}
                </ColorSwatch>
              ))}
            </View>
          </View>
        ))}
        {/* a colour of one's own: dragged on the area and the sliders, typed in any format */}
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{tr('review.color_custom')}</Text>
        <ColorPicker
          value={props.color}
          format={props.outputFormat ?? format()}
          onChange={(e) => props.onMove?.(e.formatted)}
          onChangeEnd={(e) => props.onChange(e.formatted)}
          class="gap-(--space-3)"
        >
          <ColorArea
            class="h-36 w-full"
            panelClass="rounded-(--radius-sm)"
            thumbClass="size-4 rounded-(--radius-full) shadow-lg"
            fillThumb
            accessibilityLabel={tr('review.color_area')}
            testID={props.testID ? `${props.testID}-area` : undefined}
          />
          <ColorSlider
            channel="hue"
            class="h-6 justify-center px-(--space-1)"
            trackClass="h-4 rounded-(--radius-xs)"
            thumbClass="h-6 w-1 rounded-(--radius-full) bg-foreground shadow-lg"
            accessibilityLabel={tr('review.color_hue')}
            testID={props.testID ? `${props.testID}-hue` : undefined}
          />
          <ColorSlider
            channel="alpha"
            class="h-6 justify-center px-(--space-1)"
            trackClass="h-4 rounded-(--radius-xs)"
            thumbClass="h-6 w-1 rounded-(--radius-full) bg-foreground shadow-lg"
            checkerboardColor={token('muted-foreground')}
            fillThumb
            accessibilityLabel={tr('review.color_alpha')}
            testID={props.testID ? `${props.testID}-alpha` : undefined}
          />
          <ChipGroup>
            {FORMATS.map((f) => (
              <Chip label={f.label} size="sm" selected={format() === f.value} onPress={() => format.set(f.value)} testID={`color-format-${f.value}`} />
            ))}
          </ChipGroup>
          <View class="flex-row items-center gap-(--space-2)">
            {swatch(props.color, 'h-7 w-7')}
            <ColorField
              format={format()}
              accessibilityLabel={props.label}
              class="h-7 min-w-0 flex-1 rounded-(--radius-xs) bg-muted px-(--space-2) text-(length:--type-label-large) leading-(--type-label-large-line) text-foreground focus:bg-surface-container"
              testID={props.testID ? `${props.testID}-field` : undefined}
            />
            <ColorEyeDropper
              accessibilityLabel={tr('review.color_eyedropper')}
              class="h-7 w-7 items-center justify-center rounded-(--radius-full) hover:bg-accent disabled:hidden"
            >
              <Icon name="pipette" size={16} tone="muted-foreground" />
            </ColorEyeDropper>
          </View>
        </ColorPicker>
        <If when={props.words && (props.onSave || props.onManage)}>
          <View class="flex-row flex-wrap justify-end gap-(--space-1)">
            <If when={props.onManage}>
              <Button
                label={props.words?.manage ?? ''}
                icon="swatch-book"
                variant="text"
                size="sm"
                onPress={() => {
                  open.set(false);
                  props.onManage?.();
                }}
                testID={props.testID ? `${props.testID}-manage` : undefined}
              />
            </If>
            <If when={props.onSave}>
              <Button
                label={props.words?.save ?? ''}
                icon="braces"
                variant="tonal"
                size="sm"
                onPress={() => {
                  open.set(false);
                  props.onSave?.();
                }}
                testID={props.testID ? `${props.testID}-save` : undefined}
              />
            </If>
          </View>
        </If>
      </View>
    </Popover>
  );
}
