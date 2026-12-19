// A clip that makes sound shows a quick-add on its row in the tab column (docs/decisions/media.md#sound-effects): the
// same entries as its right-click menu (sound-menu.ts soundEntries), any effect or a voice changer by name, for a
// person who does not know the menu is there. One edit each, as the menu's.
import { t as tr } from 'nsh/i18n';
import { RowSwitch } from '../ui/button';
import { menuOpener, RightMenu } from '../ui/menu';
import { soundEntries } from './sound-menu';

export function EffectAdd(props: { composition: string; element: string; id: string }) {
  const opener = menuOpener();
  return (
    <RightMenu class="" items={() => soundEntries(props.composition, props.element)} opener={opener}>
      <RowSwitch icon="wand-sparkles" label={tr('timeline.effect_add')} onPress={opener.hold} testID={`effect-add-${props.id}`} />
    </RightMenu>
  );
}
