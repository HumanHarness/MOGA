// A key drawn where it works: on the button it presses, on the field it focuses, on the card it checks. A key named on
// the control says what it does better than a line of small words about the keys (the @ picker's, before).
import { keymap, Text, View } from 'nsh';
import { TOUCH } from './touch';

/** How the platform writes a key: ⏎ and ⌘K on a Mac, Enter and Ctrl+K elsewhere; a word as it is (空格). */
export function keyLabel(k: string) {
  try {
    return keymap.label(k);
  } catch {
    return k;
  }
}

/** One key, small and rounded, in the colours of what it sits on: `on` a filled button (its ink, faint), or the
 * surface (muted). No key on a touch screen, which has none to press. */
export function KeyCap(props: { k: string; on?: 'primary' | 'surface'; testID?: string }) {
  if (TOUCH) return null;
  const primary = props.on === 'primary';
  return (
    <View
      class={`h-5 min-w-5 items-center justify-center rounded-(--radius-xs) px-(--space-1) ${primary ? 'bg-primary-foreground/20' : 'bg-surface-container-highest'}`}
      style={{ pointerEvents: 'none' }}
      testID={props.testID}
    >
      <Text
        class={`text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${primary ? 'text-primary-foreground' : 'text-muted-foreground'}`}
      >
        {keyLabel(props.k)}
      </Text>
    </View>
  );
}
