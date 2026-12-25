// Over the values of an element looked at alone (alone.ts): what the preview shows, the element or the whole picture it
// acts on, and the stretch it plays. The way into the composition a nested one places is on its tab's row (tabs.tsx).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { aloneId, aloneSpan, aloneWhole } from './alone';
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
      <View class="pl-(--space-2)" testID="alone-header">
        <Text
          class="h-8 truncate tabular-nums text-(length:--type-label-medium) leading-(--space-8) text-muted-foreground"
          testID={aloneWhole() ? 'alone-whole' : 'alone-only'}
        >
          {tr(aloneWhole() ? 'preview.alone_whole' : 'preview.alone_only', { time: time() })}
        </Text>
      </View>
    </If>
  );
}
