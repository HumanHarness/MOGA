// The preview header's quick choices (studio/features/preview-quality.ts), one button and a panel under it: motion blur
// and live code layer resolution (including where the preview bakes). They sit by the preview, not in Settings, so a heavy shot can be switched and watched again in
// two presses. The button is filled while any of them is not the default, so a lighter preview never passes for the
// export.
import { Scroll, signal, Text, View, windowSize, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { BAKES } from '../api';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { proxySettings, restoreProxies } from './proxy';
import { ProxyControls, proxyStatus } from './proxy-controls';
import {
  bakeDetails,
  MOTION_LEVELS,
  type Resolution,
  previewMotion,
  previewResolution,
  previewScale,
  RESOLUTIONS,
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

const percent = (n: number) => `${+(100 * n).toFixed(2)}%`;

export function PreviewQuality(props: { compact?: boolean }) {
  const open = signal(false);
  const changed = () => previewMotion() !== 'full' || previewResolution() !== 'full' || (proxySettings()?.mode ?? 'auto') !== 'auto';
  const details = () => (BAKES ? bakeDetails() : null);
  const size = () => `${details()!.width} × ${details()!.height}`;
  const result = () => tr('preview.bake_dimensions', { size: size(), scale: percent(details()!.scale), resolution: percent(previewScale()) });
  const hint = () => [tr('preview.quality'), details() && result(), proxyStatus()].filter(Boolean).join(' · ');
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        if (o) restoreProxies();
      }}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-80 gap-(--space-5) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          testID="preview-quality"
          accessibilityLabel={hint()}
          tooltip={<Hint>{hint()}</Hint>}
          class={`h-9 min-w-0 shrink flex-row items-center justify-center gap-(--space-2) rounded-(--radius-full) ${details() || proxyStatus() ? 'px-(--space-3)' : 'w-9'} ${changed() ? 'bg-secondary-container' : 'bg-surface-container-high hover:bg-accent'}`}
        >
          <Icon name="gauge" size={20} tone={changed() ? 'on-secondary-container' : 'muted-foreground'} />
          <If when={proxyStatus()}>
            <Text testID="proxy-status" class="min-w-0 shrink truncate tabular-nums text-(length:--type-label-medium) text-foreground">
              {proxyStatus(props.compact)}
            </Text>
          </If>
          <If when={details() && !proxyStatus()}>
            <Text
              class={`tabular-nums text-(length:--type-label-medium) font-medium ${changed() ? 'text-on-secondary-container' : 'text-foreground'}`}
              testID="preview-quality-size"
            >
              {props.compact ? percent(details()!.scale) : size()}
            </Text>
          </If>
        </View>
      }
    >
      <Scroll style={{ maxHeight: windowSize().height * 0.75 }} contentClass="gap-(--space-5)" testID="preview-quality-panel">
        <If when={proxySettings()}>
          <ProxyControls />
        </If>
        <Section title={tr('settings.motion')} body={tr(`preview.motion_item.${previewMotion()}`)}>
          <Segmented
            value={previewMotion()}
            onChange={setPreviewMotion}
            items={MOTION_LEVELS.map((value) => ({ value, label: tr(`preview.motion.${value}`) }))}
            testID="preview-motion"
          />
        </Section>
        <Section title={tr('settings.resolution')} body={tr('preview.resolution_item')}>
          <Picker
            label={tr('settings.resolution')}
            value={previewResolution()}
            onChange={(value) => setPreviewResolution(value as Resolution)}
            items={RESOLUTIONS.map((value, i) => ({ value, title: i ? `1/${2 ** i}` : tr('preview.resolution_short.full') }))}
            testID="preview-resolution"
          />
        </Section>
        <If when={details()}>
          <View class="gap-(--space-2)" testID="preview-bake-details">
            <Text class="tabular-nums text-(length:--type-label-large) font-medium text-foreground">{result()}</Text>
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {tr('preview.bake_fit', {
                size: `${details()!.fittedWidth} × ${details()!.fittedHeight}`,
                dpr: +details()!.dpr.toFixed(2),
                fit: percent(details()!.share),
              })}
            </Text>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('preview.bake_rule')}</Text>
          </View>
        </If>
      </Scroll>
    </Popover>
  );
}
