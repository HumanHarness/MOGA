// The preview header's quick choices (studio/features/preview-quality.ts), one button and a panel under it: motion blur
// and resolution. They sit by the preview, not in Settings, so a heavy shot can be switched and watched again in
// two presses. The button is filled while any of them is not the default, so a lighter preview never passes for the
// export.
import { Scroll, signal, Text, View, windowSize, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { proxySettings, restoreProxies } from './proxy';
import { ProxyControls, proxyStatus } from './proxy-controls';
import { type Resolution, previewResolution, RESOLUTIONS, setPreviewMotion, setPreviewResolution } from './preview-quality';
import { motionLevels, shownMotion } from './stage-page';

import { composition } from '../store';
import { previewFormat } from './preview-format';
import { openFormat } from './format';

export function PreviewMotion() {
  const open = signal(false);
  return (
    <Popover
      open={open()}
      onOpenChange={(e) => open.set(e.open)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="rounded-(--radius) bg-surface-container-highest p-(--space-3) shadow-lg"
      trigger={
        <View
          class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-surface-container-high px-(--space-3) hover:bg-accent"
          testID="preview-effect"
          accessibilityLabel={tr('settings.motion')}
          tooltip={<Hint off={open()}>{tr('settings.motion')}</Hint>}
        >
          <Text class="text-(length:--type-label-medium) text-foreground">{tr(`preview.motion.${shownMotion()}`)}</Text>
          <Icon name="chevron-down" size={16} tone="muted-foreground" />
        </View>
      }
    >
      <Segmented
        value={shownMotion()}
        items={motionLevels().map((value) => ({ value, label: tr(`preview.motion.${value}`) }))}
        onChange={(v) => {
          setPreviewMotion(v);
          open.set(false);
        }}
        testID="preview-effect-level"
      />
    </Popover>
  );
}

function ratio() {
  const film = previewFormat();
  if (!film) return '';
  let a = film.width,
    b = film.height;
  while (b) [a, b] = [b, a % b];
  return `${film.width / a}:${film.height / a}`;
}

export function PreviewRatio() {
  const open = signal(false);
  const dimensions = () => {
    const f = previewFormat();
    return f ? f.width + ' × ' + f.height : '';
  };
  return (
    <If
      when={!!composition()}
      else={
        <Popover
          open={open()}
          onOpenChange={(e) => open.set(e.open)}
          placement="bottom"
          align="end"
          offset={6}
          popupClass="rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
          trigger={
            <View
              class="h-8 flex-row items-center rounded-(--radius-full) bg-surface-container-high px-(--space-3) hover:bg-accent"
              testID="preview-ratio"
              accessibilityLabel={tr('format.title') + ' · ' + dimensions() + ' · ' + ratio()}
            >
              <Text class="text-(length:--type-label-medium) text-foreground">{dimensions()}</Text>
            </View>
          }
        >
          <Text class="text-(length:--type-body-medium) text-foreground">{dimensions() + ' · ' + ratio()}</Text>
        </Popover>
      }
    >
      <Button
        label={dimensions()}
        accessibilityLabel={tr('format.title') + ' · ' + dimensions() + ' · ' + ratio()}
        size="sm"
        variant="tonal"
        onPress={() => openFormat('edit')}
        testID="preview-ratio"
      />
    </If>
  );
}

function Section(props: { title: string; body: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-2)">
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{props.title}</Text>
      {props.children}
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text>
    </View>
  );
}

export function PreviewQuality(props: { compact?: boolean }) {
  const open = signal(false);
  const resolution = () => (previewResolution() === 'full' ? tr('preview.resolution_short.full') : '1/' + 2 ** RESOLUTIONS.indexOf(previewResolution()));
  const changed = () => shownMotion() !== 'full' || previewResolution() !== 'full' || (proxySettings()?.mode ?? 'auto') !== 'auto';
  const hint = () => [tr('preview.quality'), proxyStatus()].filter(Boolean).join(' · ');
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
          class={`h-8 min-w-0 shrink flex-row items-center justify-center gap-(--space-2) rounded-(--radius-full) ${props.compact ? 'w-8' : 'px-(--space-3)'} ${changed() ? 'bg-secondary-container' : 'bg-surface-container-high hover:bg-accent'}`}
        >
          <If
            when={props.compact}
            else={
              <>
                <Text class="text-(length:--type-label-medium) font-medium text-foreground">{resolution()}</Text>
                <Icon name="chevron-down" size={16} tone="muted-foreground" />
              </>
            }
          >
            <Icon name="gauge" size={16} tone={changed() ? 'on-secondary-container' : 'muted-foreground'} />
          </If>
          <If when={!props.compact && proxyStatus()}>
            <Text testID="proxy-status" class="min-w-0 shrink truncate tabular-nums text-(length:--type-label-medium) text-foreground">
              {proxyStatus(props.compact)}
            </Text>
          </If>
        </View>
      }
    >
      <Scroll style={{ maxHeight: windowSize().height * 0.75 }} contentClass="gap-(--space-5)" testID="preview-quality-panel">
        <If when={proxySettings()}>
          <ProxyControls />
        </If>
        <Section title={tr('settings.motion')} body={tr(`preview.motion_item.${shownMotion()}`)}>
          <Segmented
            value={shownMotion()}
            onChange={setPreviewMotion}
            items={motionLevels().map((value) => ({ value, label: tr(`preview.motion.${value}`) }))}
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
      </Scroll>
    </Popover>
  );
}
