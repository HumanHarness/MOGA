// A test-only entry (slider-still.test.tsx): two sliders whose row has a neighbour that shows their value. In the first
// it is the number field, as a value's row has it (features/param-rows.tsx); in the second something that grows with the
// number, whatever it is. Each says the widths its slider had and how often its value ran backwards.
import { mount, signal, Text, View } from 'nsh';
import { NumberField, Slider } from '../ui/scrub';

const RANGE = { min: -10000, max: 10000 };

function Row(props: { id: string; field?: boolean }) {
  const value = signal(0);
  const back = signal(0);
  const widths = signal<number[]>([]);
  const set = (v: number) => {
    if (v < value()) back.set(back() + 1);
    value.set(v);
  };
  return (
    <View class="gap-(--space-2)">
      <View class="flex-row items-center gap-(--space-2)" style={{ width: 280 }}>
        <View
          class="min-w-0 flex-1 flex-row"
          onLayout={(e) => {
            const w = Math.round(e.bounds.size.width);
            if (!widths().includes(w)) widths.set([...widths(), w]);
          }}
        >
          <Slider {...RANGE} value={value()} step={0.01} size="sm" onChange={set} label={props.id} testID={`${props.id}-slider`} />
        </View>
        <If when={props.field} else={<View class="h-7 bg-muted" style={{ width: 18 + 9 * String(value()).length }} />}>
          <NumberField value={value()} {...RANGE} step={0.01} decimals={2} fits={RANGE} onChange={set} label={props.id} testID={`${props.id}-field`} />
        </If>
      </View>
      <Text class="tabular-nums text-foreground">{`${props.id} at ${value()} widths ${widths().length} back ${back()}`}</Text>
    </View>
  );
}

mount(() => (
  <View class="flex-1 gap-(--space-7) bg-background p-(--space-7)">
    <Row id="field" field />
    <Row id="grows" />
  </View>
));
