// Text entry: an M3 filled text field look over nsh/base Input.
import { View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon, type IconName } from './icon';
import { spot } from './spot';

export function TextField(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  onSubmit?: () => void;
  onSelectionChange?: (at: number) => void;
  testID?: string;
  /** What the field is for, for screen readers and tests (the placeholder is only a hint). */
  label: string;
  autoFocus?: boolean;
  /** A leading icon, e.g. search. */
  icon?: IconName;
  /** No fill of its own, for a field inside a box that is the field (the composer). */
  bare?: boolean;
  /** A multiline field that takes the room it is given, in a fixed-width face (a file being edited). */
  fill?: boolean;
}) {
  const input = (
    <Input
      value={props.value}
      onChange={({ value }) => props.onChange(value)}
      onSubmit={() => props.onSubmit?.()}
      onSelectionChange={({ end }) => props.onSelectionChange?.(end)}
      placeholder={props.placeholder}
      multiline={props.multiline}
      submitBehavior={props.multiline ? 'newline' : 'submit'}
      autoFocus={props.autoFocus}
      testID={props.testID}
      accessibilityLabel={props.label}
      class={`rounded-(--radius) ${props.bare ? '' : 'bg-muted focus:bg-surface-container-highest'} px-(--space-4) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground ${props.fill ? 'flex-1 py-(--space-4) font-mono' : props.multiline ? 'py-(--space-3) min-h-11 max-h-40' : 'h-10'} ${props.icon ? 'pl-(--space-9)' : ''}`}
    />
  );
  // the guide types into a field the way a person does: through its onChange, a character at a time
  const at = spot(props.testID, undefined, { value: () => props.value, type: (t) => props.onChange(t) });
  if (!props.icon)
    return at ? (
      <View ref={at} class={props.fill ? 'flex-1' : ''}>
        {input}
      </View>
    ) : (
      input
    );
  return (
    <View ref={at} class="relative justify-center">
      {input}
      <View class="absolute left-(--space-4)" style={{ pointerEvents: 'none' }}>
        <Icon name={props.icon} size={16} tone="muted-foreground" />
      </View>
    </View>
  );
}
