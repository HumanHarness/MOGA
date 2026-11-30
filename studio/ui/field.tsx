// Text entry: an M3 filled text field look over nsh/base Input.
import { View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon, type IconName } from './icon';

export function TextField(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  onSubmit?: () => void;
  onSelectionChange?: (at: number) => void;
  testID?: string;
  autoFocus?: boolean;
  /** A leading icon, e.g. search. */
  icon?: IconName;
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
      class={`rounded-(--radius) bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground focus:bg-surface-container-highest ${props.multiline ? 'py-2.5 min-h-11 max-h-40' : 'h-10'} ${props.icon ? 'pl-9' : ''}`}
    />
  );
  if (!props.icon) return input;
  return (
    <View class="relative justify-center">
      {input}
      <View class="absolute left-3" style={{ pointerEvents: 'none' }}>
        <Icon name={props.icon} size={16} tone="muted-foreground" />
      </View>
    </View>
  );
}
