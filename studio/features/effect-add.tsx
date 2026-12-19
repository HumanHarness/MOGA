// A clip that makes sound shows a quick-add on its row in the tab column (docs/decisions/media.md#sound-effects), for a
// person who does not know its right-click menu is there: it opens the palette on its sound effect cards
// (palette-sounds.ts), each voice changer and effect heard on a test sound before it is added, and Enter or a press adds
// the one chosen to this clip. Its right-click menu keeps every effect by name.
import { t as tr } from 'nsh/i18n';
import { RowSwitch } from '../ui/button';
import { openEffects } from './palette-effects';

export function EffectAdd(props: { id: string }) {
  return <RowSwitch icon="wand-sparkles" label={tr('timeline.effect_add')} onPress={() => openEffects(props.id, 'sound')} testID={`effect-add-${props.id}`} />;
}
