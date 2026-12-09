// A field for an API key: what was pasted shows only its first and last four characters, the rest dots, so a key on
// screen (a screen share, a screenshot) cannot be read off it. Pressing it shows the key whole again, selected, to fix
// or replace, as does typing into it; it hides again once the field loses the focus.
import { signal, Text, type InputRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { TextField } from './field';

/** A key as shown while hidden: "sk-a••••••x9Qz"; a short one all dots. */
export const maskKey = (k: string) => (k.length > 12 ? `${k.slice(0, 4)}••••••${k.slice(-4)}` : '•'.repeat(k.length));

export function KeyField(props: { value: string; onChange: (v: string) => void; onSubmit?: () => void; placeholder?: string; label: string; testID: string }) {
  const editing = signal(false);
  let input: InputRef | undefined;
  const show = () => {
    editing.set(true);
    queueMicrotask(() => input?.focus());
  };
  return (
    <If
      when={!props.value || editing()}
      else={
        <Press
          onPress={show}
          class="h-10 flex-row items-center rounded-(--radius) bg-muted px-(--space-4) hover:bg-surface-container-highest"
          accessibilityLabel={props.label}
          testID={`${props.testID}-hidden`}
        >
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">
            {maskKey(props.value.trim())}
          </Text>
        </Press>
      }
    >
      <TextField
        value={props.value}
        onChange={props.onChange}
        onSubmit={props.onSubmit}
        // typed by hand: shown whole while it has the focus, not swapped for the dots after its first character
        onFocus={() => editing.set(true)}
        onBlur={() => editing.set(false)}
        // a paste is a whole key: hidden at once
        onPaste={() => setTimeout(() => editing.set(false))}
        selectTextOnFocus
        inputRef={(r) => (input = r)}
        placeholder={props.placeholder}
        label={props.label}
        testID={props.testID}
      />
    </If>
  );
}
