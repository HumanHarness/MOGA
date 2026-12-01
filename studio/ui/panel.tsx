// A panel: a rounded tonal block on the window's background, a header of one fixed height (tabs, a title, actions;
// it scrolls sideways when they do not fit) and a body that takes the rest. Every panel in the window is one of these,
// so gaps, header heights and colors stay the same everywhere and follow the theme.
import { View, type JSX } from 'nsh';

export function Panel(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID={props.testID}>
      {props.children}
    </View>
  );
}

/** The fixed-height top of a panel. What can outgrow it (a row of tabs) scrolls sideways inside it; `inset` drops the
 * side padding, for tabs that fill the width. */
export function PanelHeader(props: { children?: JSX.Element; inset?: boolean }) {
  return <View class={`h-(--panel-header) shrink-0 flex-row items-center gap-(--space-3) ${props.inset ? '' : 'px-(--space-5)'}`}>{props.children}</View>;
}

export function PanelBody(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1" testID={props.testID}>
      {props.children}
    </View>
  );
}
