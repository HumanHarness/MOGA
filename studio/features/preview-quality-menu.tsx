// The preview header's quick choices (studio/features/preview-quality.ts), one button and a panel under it: motion blur,
// the engine that draws the preview (an experiment) and, where the preview bakes (BAKES), resolution. They sit by the preview, not in Settings, so a heavy shot can be switched and watched again in
// two presses. The button is filled while any of them is not the default, so a lighter preview never passes for the
// export.
import { signal, Text, View, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { BAKES } from '../api';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { Segmented } from '../ui/tabs';
import {
  ENGINES,
  MOTION_LEVELS,
  previewEngine,
  previewMotion,
  previewResolution,
  RESOLUTIONS,
  setPreviewEngine,
  setPreviewMotion,
  setPreviewResolution,
} from './preview-quality';

function Section(props: { title: string; body: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-2)">
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{props.title}</Text>
      {props.children}
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text>
    </View>
  );
}

export function PreviewQuality() {
  const open = signal(false);
  const changed = () => previewMotion() !== 'full' || (BAKES && previewResolution() !== 'full') || previewEngine() !== 'page';
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => open.set(o)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-80 gap-(--space-5) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          testID="preview-quality"
          accessibilityLabel={tr('preview.quality')}
          tooltip={<Hint>{tr('preview.quality')}</Hint>}
          class={`h-9 w-9 items-center justify-center rounded-(--radius-full) ${changed() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        >
          <Icon name="gauge" size={20} tone={changed() ? 'on-secondary-container' : 'muted-foreground'} />
        </View>
      }
    >
      <View class="gap-(--space-5)" testID="preview-quality-panel">
        <Section title={tr('settings.motion')} body={tr(`preview.motion_item.${previewMotion()}`)}>
          <Segmented
            value={previewMotion()}
            onChange={setPreviewMotion}
            items={MOTION_LEVELS.map((value) => ({ value, label: tr(`preview.motion.${value}`) }))}
            testID="preview-motion"
          />
        </Section>
        <Section title={tr('preview.engine')} body={tr(`preview.engine_item.${previewEngine()}`)}>
          <Segmented
            value={previewEngine()}
            onChange={setPreviewEngine}
            items={ENGINES.map((value) => ({ value, label: tr(`preview.engine_short.${value}`) }))}
            testID="preview-engine"
          />
        </Section>
        {!BAKES ? null : (
          <Section title={tr('settings.resolution')} body={tr(`preview.resolution_item.${previewResolution()}`)}>
            <Segmented
              value={previewResolution()}
              onChange={setPreviewResolution}
              items={RESOLUTIONS.map((value) => ({ value, label: tr(`preview.resolution_short.${value}`) }))}
              testID="preview-resolution"
            />
          </Section>
        )}
      </View>
    </Popover>
  );
}
