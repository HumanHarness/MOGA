// A test-only entry (drag-speed.test.tsx): a number field with room above and below it for a drag to change speed.
import { mount, signal, Text, View } from 'nsh';
import { NumberField } from '../ui/scrub';

const value = signal(500);
const steps = signal<number[]>([]);

mount(() => (
  <View class="flex-1 items-start bg-background px-(--space-7)" style={{ paddingTop: 100 }}>
    <NumberField
      value={value()}
      min={0}
      max={10000}
      step={1}
      decimals={1}
      fits={{ min: 0, max: 10000 }}
      label="size"
      testID="field"
      onChange={(v) => {
        steps.set([...steps(), Math.abs(v - value())]);
        value.set(v);
      }}
    />
    <Text class="pt-(--space-7) tabular-nums text-foreground">{`at ${value()} biggest ${Math.max(0, ...steps())}`}</Text>
  </View>
));
