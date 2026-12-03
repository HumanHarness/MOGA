// Text entry: an M3 filled text field look over nsh/base Input.
import { View, type PasteEvent } from 'nsh';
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
  /** A search bar on its own (the palette's): taller, with the larger corners its container's padding leaves. */
  large?: boolean;
  /** Its text selected as it takes the focus (a name to retype, as a new folder's). */
  selectTextOnFocus?: boolean;
  onBlur?: () => void;
  /** Escape pressed in it. */
  onEscape?: () => void;
  /** What was pasted into it (files too: a screenshot, a copied image); with pasteReport, the paste inserts no text. */
  onPaste?: (e: PasteEvent) => void;
  pasteReport?: boolean;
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
      selectTextOnFocus={props.selectTextOnFocus}
      onBlur={props.onBlur}
      onPaste={props.onPaste}
      pasteBehavior={props.pasteReport ? 'report' : undefined}
      onKeyPress={props.onEscape ? ({ key }) => key === 'Escape' && props.onEscape?.() : undefined}
      testID={props.testID}
      accessibilityLabel={props.label}
      class={`${props.large ? 'rounded-(--radius-lg)' : 'rounded-(--radius)'} ${props.bare ? '' : 'bg-muted focus:bg-surface-container-highest'} px-(--space-4) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground ${props.multiline ? 'pt-(--space-4) pb-(--space-2) min-h-11 max-h-40' : props.large ? 'h-12' : 'h-10'} ${props.icon ? 'pl-(--space-9)' : ''}`}
    />
  );
  // the guide types into a field the way a person does: through its onChange, a character at a time
  const at = spot(props.testID, undefined, { value: () => props.value, type: (t) => props.onChange(t) });
  if (!props.icon) return at ? <View ref={at}>{input}</View> : input;
  return (
    <View ref={at} class="relative justify-center">
      {input}
      <View class="absolute left-(--space-4)" style={{ pointerEvents: 'none' }}>
        <Icon name={props.icon} size={16} tone="muted-foreground" />
      </View>
    </View>
  );
}
