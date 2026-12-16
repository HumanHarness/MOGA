// Text entry: an M3 filled text field look over nsh/base Input.
import { cleanup, keymap, Text, View, type InputRef, type JSX, type PasteEvent } from 'nsh';
import { Input } from 'nsh/base';
import { imeGuard, type SendSetting } from './send-keys';
import { heardKeyboard } from './keyboard';
import { Icon, type IconName } from './icon';
import { spot } from './spot';
import { CONTROL_HEIGHT } from './control';

export function TextField(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** The placeholder on one line, cut with an ellipsis, however narrow the field: a multiline field that shares a row
   * (the selection toolbar's) stays one line tall until something is typed. */
  placeholderOneLine?: boolean;
  multiline?: boolean;
  onSubmit?: () => void;
  /** Several lines that submit as the chat's composer sends (the setting: Enter, or Ctrl/⌘+Enter, as `sendKeyNow` in
   * keyboard.ts makes it on a touch screen), the rest of the Enter keys starting a line; an Enter an input method takes
   * does neither. The on-screen keyboard's return key says Send where Enter sends. */
  sendKey?: SendSetting;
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
  onFocus?: () => void;
  /** Drawn at the field's right, over it (a key that focuses it: the @ picker's /). */
  trailing?: JSX.Element | null;
  /** Escape pressed in it. */
  onEscape?: () => void;
  /** What was pasted into it (files too: a screenshot, a copied image); with pasteReport, the paste inserts no text. */
  onPaste?: (e: PasteEvent) => void;
  pasteReport?: boolean;
  /** The input itself, to give it the focus from elsewhere (a key). */
  inputRef?: (r: InputRef) => void;
}) {
  const ime = imeGuard();
  // Enter submits natively where the setting says Enter; Ctrl/⌘+Enter is the field's key while it has the focus
  const submit = () => {
    if (!ime.active) props.onSubmit?.();
  };
  const sendsOnEnter = () => !props.multiline || props.sendKey === 'enter';
  let unbind: (() => void) | undefined;
  let unbindEscape: (() => void) | undefined;
  const blur = () => {
    unbind?.();
    unbind = undefined;
    unbindEscape?.();
    unbindEscape = undefined;
  };
  cleanup(() => {
    ime.dispose();
    blur();
  });
  const input = (
    <Input
      ref={props.inputRef}
      value={props.value}
      onChange={({ value }) => props.onChange(value)}
      onSubmit={submit}
      onCompositionChange={(e) => ime.change(e.composing)}
      onSelectionChange={({ end }) => props.onSelectionChange?.(end)}
      placeholder={props.placeholderOneLine ? undefined : props.placeholder}
      multiline={props.multiline}
      submitBehavior={sendsOnEnter() ? 'submit' : 'newline'}
      returnKeyType={props.sendKey && sendsOnEnter() ? 'send' : undefined}
      autoFocus={props.autoFocus}
      selectTextOnFocus={props.selectTextOnFocus}
      onFocus={() => {
        props.onFocus?.();
        blur();
        // 'always': a multiline input would otherwise keep Ctrl/⌘+Enter as its own
        if (props.multiline && props.sendKey === 'mod-enter')
          unbind = keymap.bind(
            'mod+enter',
            () => {
              heardKeyboard();
              submit();
            },
            { when: 'always' },
          );
        // Escape is the field's while it has the focus: the app's own Escape (letting go of what is picked, shortcuts.ts)
        // fires in text fields too and would take the key first. Keys an input method composes never reach the keymap
        if (props.onEscape) unbindEscape = keymap.bind('escape', () => props.onEscape?.(), { when: 'always', overFocused: true });
      }}
      onBlur={() => {
        blur();
        props.onBlur?.();
      }}
      onPaste={props.onPaste}
      pasteBehavior={props.pasteReport ? 'report' : undefined}
      testID={props.testID}
      accessibilityLabel={props.label}
      class={`${props.large ? 'rounded-(--radius-lg)' : 'rounded-(--radius)'} ${props.bare ? '' : 'bg-muted focus:bg-surface-container-highest'} px-(--space-4) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground ${props.multiline ? 'pt-(--space-4) pb-(--space-2) min-h-11 max-h-40' : CONTROL_HEIGHT[props.large ? 'lg' : 'md']} ${props.icon ? 'pl-(--space-9)' : ''}`}
    />
  );
  // the guide types into a field the way a person does: through its onChange, a character at a time
  const at = spot(props.testID, undefined, { value: () => props.value, type: (t) => props.onChange(t) });
  // an Input's own placeholder wraps with the field; drawn over it instead, it keeps to one line
  const hint = props.placeholderOneLine ? (
    <If when={!props.value && props.placeholder}>
      <View
        class={`absolute inset-x-0 top-0 px-(--space-4) ${props.multiline ? 'pt-(--space-4)' : 'h-full justify-center'} ${props.icon ? 'pl-(--space-9)' : ''}`}
        style={{ pointerEvents: 'none' }}
      >
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{props.placeholder}</Text>
      </View>
    </If>
  ) : null;
  if (!props.icon && !hint) return at ? <View ref={at}>{input}</View> : input;
  if (!props.icon)
    return (
      <View ref={at} class="relative">
        {input}
        {hint}
      </View>
    );
  return (
    <View ref={at} class="relative justify-center">
      {input}
      {hint}
      <View class="absolute left-(--space-4)" style={{ pointerEvents: 'none' }}>
        <Icon name={props.icon} size={16} tone="muted-foreground" />
      </View>
      {props.trailing ? (
        <View class="absolute right-(--space-4)" style={{ pointerEvents: 'none' }}>
          {props.trailing}
        </View>
      ) : null}
    </View>
  );
}
