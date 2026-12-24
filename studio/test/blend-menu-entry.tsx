// A test-only entry: the words two picked layers share, an align and a blend, each in the field the tab column's header
// gives it (features/tsx-layers-fixed.tsx), beside what the preview's stage is sent.
import { mount, signal, Text, View, type WebViewRef } from 'nsh';
import { attachStage } from '../features/preview-stage';
import { FixedRow } from '../features/tsx-layers-fixed';

const sent = signal<string[]>([]);
attachStage({ postMessage: (m: string) => sent.set([...sent(), m]) } as unknown as WebViewRef);
mount(() => (
  <View class="h-full w-full bg-background p-(--space-6)">
    <FixedRow fixed={{ attr: 'align', kind: 'text', values: [{ layer: 'a', v: 'left' }], same: true }} />
    <FixedRow fixed={{ attr: 'blend', kind: 'text', values: [{ layer: 'a', v: 'normal' }], same: true }} />
    <Text testID="sent">{sent().join(' ')}</Text>
  </View>
));
