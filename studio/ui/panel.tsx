// A panel: a rounded tonal block on the window's background, a header of one fixed height (an icon and a label that
// say what it is for, then its tabs or actions) and a body that takes the rest. Every panel in the window is one of
// these, so gaps, header heights and colors stay the same everywhere and follow the theme.
import { Text, View, type JSX } from 'nsh';
import { IconButton } from './button';
import { Icon, type IconName } from './icon';

export function Panel(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID={props.testID}>
      {props.children}
    </View>
  );
}

/** The fixed-height top of a panel: icon + label, then whatever follows (tabs, actions), and a close button when the
 * panel can be closed. What can outgrow it (a row of tabs) scrolls sideways inside it; `inset` drops the side padding,
 * for tabs that fill the width. */
export function PanelHeader(props: { children?: JSX.Element; icon?: IconName; title?: string; onClose?: () => void; inset?: boolean }) {
  return (
    <View class={`h-(--panel-header) shrink-0 flex-row items-center gap-(--space-3) ${props.inset ? '' : 'px-(--space-5)'}`}>
      {props.icon ? <Icon name={props.icon} size={18} tone="muted-foreground" /> : null}
      {props.title ? <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold text-foreground">{props.title}</Text> : null}
      {props.children}
      {props.onClose ? <IconButton icon="x" label={`关闭 ${props.title ?? ''}`.trim()} size="sm" onPress={props.onClose} /> : null}
    </View>
  );
}

export function PanelBody(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1" testID={props.testID}>
      {props.children}
    </View>
  );
}
