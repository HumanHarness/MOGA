// The Control Rail: one full-height column at the window's left edge. Its switches show and hide the panels (pressing
// the one already shown hides it, so the preview gets the room), and dragged out they put one where it is dropped: a
// side, or another panel's header as a tab. Settings sit at the bottom.
import { Image, Text, token, View } from 'nsh';
import mark from '../art/moga-mark.svg';
import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { DragSource } from '../ui/panel';
import { spot } from '../ui/spot';
import { isOpen, open, panels, toggleSide, type PanelDef } from '../panels';

function Switch(props: { p: PanelDef }) {
  const on = () => isOpen(props.p.id);
  // dragged off the rail, a panel opens where it is dropped: a side, or another panel's header as a tab
  return (
    <DragSource id={props.p.id}>
      <Press
        // the guide's click on a switch shows the panel (a second click of a person's would hide it)
        ref={spot(`rail-${props.p.id}`, () => () => open(props.p.id))}
        onPress={() => toggleSide(props.p.id)}
        selected={on()}
        accessibilityLabel={props.p.title}
        class="group items-center gap-(--space-1) py-(--space-2)"
        testID={`rail-${props.p.id}`}
      >
        <View class="h-8 w-14 items-center justify-center rounded-(--radius-full) group-hover:bg-accent group-selected:bg-secondary-container">
          <Icon name={props.p.icon} size={20} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />
        </View>
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground group-selected:text-foreground">
          {props.p.title}
        </Text>
      </Press>
    </DragSource>
  );
}

export function Rail() {
  const top = () => panels().filter((p) => p.place === 'side' && !p.bottom);
  const bottom = () => panels().filter((p) => p.place === 'side' && p.bottom);
  return (
    <View class="w-(--rail-width) items-center rounded-(--radius-lg) bg-surface-container-low pb-(--space-3) pt-(--space-5)" testID="rail">
      {/* the MOGA logo: the M3 Expressive soft-burst on its container tile, no letters */}
      <View class="mb-(--space-3) h-10 w-10 items-center justify-center rounded-(--radius) bg-primary-container" testID="rail-logo">
        <Image src={mark} style={{ width: 26, height: 26, tintColor: token('primary') }} />
      </View>
      {top().map((p) => (
        <Switch p={p} />
      ))}
      {/* the preview and the panels that start under it (the timeline): each shows or hides from here, wherever it is */}
      {panels()
        .filter((p) => p.place === 'sub')
        .map((p) => (
          <Switch p={p} />
        ))}
      <View class="flex-1" />
      {bottom().map((p) => (
        <Switch p={p} />
      ))}
    </View>
  );
}
