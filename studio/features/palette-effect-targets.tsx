// The layers an effect can go on, in the palette under its effect cards (VeReach, 2026-12-20: with nothing picked, drag
// an effect onto a layer): a card dragged onto one, or a press on one, adds the highlighted effect to that layer alone.
// They are here, not only in the tab column, because the palette is a modal sheet: a drag stays in the root view it
// started in (nsh core/drag.rs), so the tab column under the sheet never takes it. One that cannot take the effect (a
// picture or a video for a picture effect, anything but a sound clip for a sound effect) is shown faded and says why.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { Chip } from '../ui/chip';
import { effectDrop, effectFits, applyEffect } from './palette-effects';
import { isSoundEffect } from './palette-sounds';
import { nodeIcon } from './node-look';
import { tsxOpen } from './tsx-open';
import { reveal } from './tsx-nodes';

/** The composition's layers and elements, nested ones after the one holding them. */
function layersOf(els: TsxEl[]): TsxEl[] {
  return els.flatMap((e) =>
    e.tag === 'Layer' || e.tag === 'Group'
      ? [...(e.tag === 'Layer' ? [e] : []), ...layersOf(e.children.filter((c) => c.tag === 'Layer' || c.tag === 'Group'))]
      : ['Image', 'Video', 'Text', 'Audio'].includes(e.tag)
        ? [e]
        : [],
  );
}

export function EffectTargets(props: { effect: () => string | undefined; done: () => void }) {
  const layers = () => layersOf(tsxOpen()?.tree.root[0]?.children ?? []);
  const sound = () => isSoundEffect(props.effect() ?? '');
  const takes = (l: TsxEl) => effectFits(props.effect() ?? '', l);
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-2) px-(--space-1)" testID="palette-effect-targets">
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
        {sound() ? tr('effects.sound_targets') : tr('effects.targets')}
      </Text>
      {layers().map((l) => (
        <View {...effectDrop(l, reveal)}>
          <Chip
            label={l.id}
            icon={l.tag === 'Layer' ? 'layers' : nodeIcon(l)}
            size="sm"
            gone={!takes(l)}
            hint={takes(l) ? tr('effects.target_hint', { layer: l.id }) : sound() ? tr('effects.sound_target_cannot') : tr('effects.target_cannot')}
            onPress={() => {
              const id = props.effect();
              if (!id || !takes(l)) return;
              props.done();
              void applyEffect(id, [l.id], reveal);
            }}
            testID={`palette-effect-target-${l.id}`}
          />
        </View>
      ))}
    </View>
  );
}
