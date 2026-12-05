// A test-only entry: one row with the peek a row of the element list has (features/peek.ts), on no stage, so a finger
// held on it, let go on it and dragged off it can be driven on the headless iPad (peek.test.tsx). It shows whether an
// element is outlined (the preview's hovered element) and how many times the row was pressed.
import { mount, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { peek } from '../features/peek';
import { hovered } from '../features/preview-stage';

const BOX = { x: 100, y: 100, w: 200, h: 120 };

function Row() {
  const pressed = signal(0);
  const p = peek(() => ({ layer: 'demo-swatch', box: BOX }));
  return (
    <View class="flex-1 gap-(--space-5) p-(--space-8)">
      <View {...p.hover} class="w-80">
        <Press {...p.press} onPress={() => pressed.set(pressed() + 1)} class="h-11 justify-center bg-surface-container-high px-(--space-4)" testID="row">
          <Text class="text-foreground">demo-swatch</Text>
        </Press>
      </View>
      <Text class="text-foreground" testID="pressed">{`pressed ${pressed()}`}</Text>
      <If when={hovered()}>
        <Text class="text-foreground" testID="hovered-box">{`outlined ${hovered()!.layer}`}</Text>
      </If>
    </View>
  );
}

mount(() => <Row />);
