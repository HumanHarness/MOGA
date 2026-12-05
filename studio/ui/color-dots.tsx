// An element's main colours as dots after its name (its fill, its text's colour, a gradient's stops: up to three, each a
// little over the one before), so a row or a chip says which element on the frame it is before it is pressed. The stage
// reads them from the element's props in the theme shown (core/element-colors.ts). Each dot sits in a hairline of the
// foreground's tone, so a white fill shows on a light surface and a black one on a dark surface. An element with none
// (a picture, a nested composition) shows nothing.
import { View } from 'nsh';

/** A dot's size and its hairline, and how far each dot goes over the one before it. */
const DOT = 8;
const HAIRLINE = 1;
const OVERLAP = 3;

export function ColorDots(props: { colors: readonly string[] | undefined; testID?: string }) {
  return (
    <If when={props.colors?.length}>
      <View class="shrink-0 flex-row items-center" testID={props.testID} accessibilityElementsHidden>
        {(props.colors ?? []).map((c, i) => (
          <View class="rounded-(--radius-full) bg-foreground/40" style={{ padding: HAIRLINE, marginLeft: i ? -OVERLAP : 0 }}>
            <View
              class="rounded-(--radius-full)"
              style={{ width: DOT, height: DOT, backgroundColor: c }}
              testID={props.testID ? `${props.testID}-${i}` : undefined}
            />
          </View>
        ))}
      </View>
    </If>
  );
}
