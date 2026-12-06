// The preview header's quick choices (studio/features/preview-quality.ts), one button and a panel under it: motion blur
// and, where the preview bakes (not the web version, which has no encoder), resolution and what playing does at a heavy
// second not baked yet. They sit by the preview, not in Settings, so a heavy shot can be switched and watched again in
// two presses. The button is filled while any of them is not the default, so a lighter preview never passes for the
// export.
import { signal, Text, View, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { WEB } from '../api';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { Segmented } from '../ui/tabs';
import {
  MOTION_LEVELS,
  previewMotion,
  previewResolution,
  previewStall,
  RESOLUTIONS,
  setPreviewMotion,
  setPreviewResolution,
  setPreviewStall,
  STALLS,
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
  const changed = () => previewMotion() !== 'full' || (!WEB && (previewResolution() !== 'full' || previewStall() !== 'wait'));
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
        {WEB ? null : (
          <>
            <Section title={tr('settings.resolution')} body={tr(`preview.resolution_item.${previewResolution()}`)}>
              <Segmented
                value={previewResolution()}
                onChange={setPreviewResolution}
                items={RESOLUTIONS.map((value) => ({ value, label: tr(`preview.resolution_short.${value}`) }))}
                testID="preview-resolution"
              />
            </Section>
            <Section title={tr('preview.stall')} body={tr(`preview.stall_item.${previewStall()}`)}>
              <Segmented
                value={previewStall()}
                onChange={setPreviewStall}
                items={STALLS.map((value) => ({ value, label: tr(`preview.stall_short.${value}`) }))}
                testID="preview-stall"
              />
            </Section>
          </>
        )}
      </View>
    </Popover>
  );
}
