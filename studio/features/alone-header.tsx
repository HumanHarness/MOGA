// Over the values of an element looked at alone (alone.ts): what the preview shows, the element or the whole picture it
// acts on, and the stretch it plays. A nested composition is shown as it is placed here, so the way into the
// composition itself, whose changes reach every use, is a button of its own.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, Hint } from '../ui/button';
import { aloneId, aloneSpan, aloneWhole } from './alone';
import { openComposition } from './open-composition';
import { sourceComposition } from './open-layer';
import { iconsOnly } from './tab-layout';

/** Seconds as short as they are exact to a hundredth: 1, 2.5, 0.33. */
const short = (t: number) => String(Math.round(t * 100) / 100);
const time = () => {
  const s = aloneSpan();
  return s ? `${short(s.from)}–${short(s.to)} s` : '';
};

export function AloneHeader() {
  return (
    <If when={aloneId() && !iconsOnly()}>
      <View class="gap-(--space-1) pl-(--space-2)" testID="alone-header">
        <Text
          class="h-8 truncate tabular-nums text-(length:--type-label-medium) leading-(--space-8) text-muted-foreground"
          testID={aloneWhole() ? 'alone-whole' : 'alone-only'}
        >
          {tr(aloneWhole() ? 'preview.alone_whole' : 'preview.alone_only', { time: time() })}
        </Text>
        <If when={sourceComposition(aloneId())}>
          {(name) => (
            <View class="self-start" tooltip={<Hint>{tr('preview.open_source_hint')}</Hint>}>
              <Button size="sm" variant="tonal" icon="layers" label={tr('preview.open_source')} onPress={() => openComposition(name())} testID="alone-source" />
            </View>
          )}
        </If>
      </View>
    </If>
  );
}
