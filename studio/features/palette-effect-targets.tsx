// The layers an effect can go on, in the palette under its effect cards (VeReach, 2026-12-20: with nothing picked, drag
// an effect onto a layer): a card dragged onto one, or a press on one, adds the highlighted effect to that layer alone.
// They are here, not only in the tab column, because the palette is a modal sheet: a drag stays in the root view it
// started in (nsh core/drag.rs), so the tab column under the sheet never takes it. A layer that cannot take a picture
// effect (a picture, a video) is shown faded and says why.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { EFFECT_PRESETS, presetFits } from '../../core/effect-presets.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { Chip } from '../ui/chip';
import { effectDrop, applyEffect } from './palette-effects';
import { nodeIcon } from './node-look';
import { tsxOpen } from './tsx-open';
import { reveal } from './tsx-nodes';

/** The composition's layers and elements, nested ones after the one holding them. */
function layersOf(els: TsxEl[]): TsxEl[] {
  return els.flatMap((e) =>
    e.tag === 'Layer' || e.tag === 'Group'
      ? [...(e.tag === 'Layer' ? [e] : []), ...layersOf(e.children.filter((c) => c.tag === 'Layer' || c.tag === 'Group'))]
      : ['Image', 'Video', 'Text'].includes(e.tag)
        ? [e]
        : [],
  );
}

export function EffectTargets(props: { effect: () => string | undefined; done: () => void }) {
  const layers = () => layersOf(tsxOpen()?.tree.root[0]?.children ?? []);
  const takes = (l: TsxEl) => presetFits(l, EFFECT_PRESETS[0]!).ok;
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-2) px-(--space-1)" testID="palette-effect-targets">
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{tr('effects.targets')}</Text>
      {layers().map((l) => (
        <View {...effectDrop(l, reveal)}>
          <Chip
            label={l.id}
            icon={l.tag === 'Layer' ? 'layers' : nodeIcon(l)}
            size="sm"
            gone={!takes(l)}
            hint={takes(l) ? tr('effects.target_hint', { layer: l.id }) : tr('effects.target_cannot')}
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
