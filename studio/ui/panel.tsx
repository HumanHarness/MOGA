// A panel: a rounded tonal block on the window's background, a header of one fixed height (an icon and a label that
// say what it is for, then its tabs or actions) and a body that takes the rest. Every panel in the window is one of
// these, so gaps, header heights and colors stay the same everywhere and follow the theme.
import { signal, Text, View, type JSX } from 'nsh';
import { Button as Press, Tooltip } from 'nsh/base';
import { IconButton } from './button';
import { dragAt, draggingPanel, dropDock, hide, moveTo, type Dock } from '../panels';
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
export function PanelHeader(props: {
  children?: JSX.Element;
  icon?: IconName;
  title?: string;
  onClose?: () => void;
  inset?: boolean;
  /** The panel's id: its icon and title become the handle that moves it (drag) and hides it (press). */
  handle?: string;
  /** false: the handle only hides the panel (the preview, which stays in the middle). */
  movable?: boolean;
}) {
  const label = (
    <>
      {props.icon ? <Icon name={props.icon} size={18} tone="muted-foreground" /> : null}
      {props.title ? <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold text-foreground">{props.title}</Text> : null}
    </>
  );
  return (
    <View class={`h-(--panel-header) shrink-0 flex-row items-center gap-(--space-3) ${props.inset ? '' : 'px-(--space-5)'}`}>
      {props.handle ? (
        <View
          // a move past a few points claims the pointer from the press (which hides): from then on it is a drag
          onMoveShouldSetResponderCapture={(_, g) => props.movable !== false && Math.hypot(g.dx, g.dy) > 4}
          onResponderGrant={(e) => {
            draggingPanel.set(props.handle!);
            follow({ x: e.pageX, y: e.pageY });
          }}
          onResponderMove={(e) => follow({ x: e.pageX, y: e.pageY })}
          onResponderRelease={(e) => dropPanel(props.handle!, { x: e.pageX, y: e.pageY }, false)}
          onResponderTerminate={(e) => dropPanel(props.handle!, { x: e.pageX, y: e.pageY }, true)}
        >
          <Press
            onPress={() => hide(props.handle!)}
            class={`-mx-(--space-2) h-8 flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-2) hover:bg-accent ${draggingPanel() === props.handle ? 'bg-secondary-container' : ''}`}
            accessibilityLabel={`${props.title ?? ''}：${props.movable === false ? '' : '拖动换位置，'}点一下收起`}
            tooltip={
              <Tooltip class="rounded-(--radius-sm) bg-inverse-surface px-(--space-3) py-(--space-2)" delay={600}>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-inverse-on-surface">
                  {props.movable === false ? '点一下收起' : '拖动换位置，点一下收起'}
                </Text>
              </Tooltip>
            }
            testID={`handle-${props.handle}`}
          >
            {label}
          </Press>
        </View>
      ) : (
        label
      )}
      {props.children}
      {props.onClose ? <IconButton icon="x" label={`关闭 ${props.title ?? ''}`.trim()} size="sm" onPress={props.onClose} /> : null}
    </View>
  );
}

/** Where a dragged panel lands: the dock under the pointer (its edge columns, or under the preview). */
export const windowSize = signal({ width: 1440, height: 900 });
export function dockAt(p: { x: number; y: number }): Dock | null {
  const { width, height } = windowSize();
  if (p.x < width * 0.3) return 'left';
  if (p.x > width * 0.75) return 'right';
  if (p.y > height * 0.55) return 'bottom';
  return null;
}
function follow(at: { x: number; y: number }) {
  dragAt.set(at);
  dropDock.set(dockAt(at));
}
function dropPanel(id: string, at: { x: number; y: number }, cancelled: boolean) {
  draggingPanel.set(null);
  dropDock.set(null);
  dragAt.set(null);
  const d = cancelled ? null : dockAt(at);
  if (d) moveTo(id, d);
}

export function PanelBody(props: { children?: JSX.Element; testID?: string }) {
  return (
    <View class="flex-1" testID={props.testID}>
      {props.children}
    </View>
  );
}
