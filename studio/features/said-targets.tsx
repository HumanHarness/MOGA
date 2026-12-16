// What a piece of feedback is about, on its card (playbar-ticks.tsx SaidCard): one chip per target, a gone one struck
// through, a rebuilt one marked (docs/decisions/feedback.md#feedback-bar). Pointing at a chip lights that target alone;
// a press goes there: the playhead to its moment, and an element picked on the timeline and the frame, keyframes on
// their row. A gone one goes nowhere.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { idOfPath, type Target } from '../../core/feedback-targets.ts';
import type { TargetNow } from '../../core/feedback-place.ts';
import { Chip } from '../ui/chip';
import { KIND_LABEL } from '../ui/labels';
import { timeline } from '../store';
import { pickLayer, seek } from './feedback';
import { keyPicked } from './key-picked';
import { keyId } from './key-pick';
import { lit, litOf } from './feedback-lit';
import { scoped } from '../scope';

/** The card open now and which of its targets showed rebuilt when it opened: opening it took the mark away
 * (seen_rebuilt), but the card keeps showing it until it closes. */
export const rebuiltShown = scoped<{ id: string; at: Set<number> } | null>(null);

/** A target in words: an element or node by its id, keyframes by their element and value, a region as circled. */
function nameOf(g: Target): string {
  if ('element' in g) return idOfPath(g.element);
  if ('node' in g) return idOfPath(g.node);
  if ('keys' in g) return `${idOfPath(g.keys)} · ${g.value}`;
  return tr('pick.circle');
}

/** Picks what a target names: its element, or its keyframes (each at its time on the element's own clock). */
function pick(g: Target) {
  if ('element' in g) return pickLayer('', idOfPath(g.element));
  if ('node' in g) return pickLayer('', idOfPath(g.node));
  if ('keys' in g && g.at?.length) {
    const fps = timeline()?.fps ?? 30;
    keyPicked.set(new Set(g.at.map((a) => keyId({ element: idOfPath(g.keys), name: g.value, frame: Math.round(a * fps) }))));
  }
}

export function TargetChips(props: { id?: string; targets: TargetNow[]; t: number; to?: number }) {
  const shown = (i: number) => !!props.id && rebuiltShown()?.id === props.id && rebuiltShown()!.at.has(i);
  return (
    <View class="flex-row flex-wrap gap-(--space-2)" testID="said-targets">
      {props.targets
        .map((y, i) => ({ ...y, ...(!y.gone && shown(i) ? { rebuilt: true as const } : {}) }))
        .map((x, i) => (
          <View onMouseEnter={() => !x.gone && lit.set(litOf({ t: props.t, to: props.to, targets: [x] }))} onMouseLeave={() => lit.set(null)}>
            <Chip
              size="sm"
              label={x.rebuilt ? `${nameOf(x.target)} · ${tr('feedback.rebuilt')}` : nameOf(x.target)}
              icon={'keys' in x.target ? 'diamond' : undefined}
              look={'element' in x.target ? (KIND_LABEL[x.target.kind?.toLowerCase() ?? ''] ?? undefined) : undefined}
              gone={!!x.gone}
              hint={x.gone ? tr('feedback.gone_hint') : x.rebuilt ? tr('feedback.rebuilt_hint') : undefined}
              // a press goes there: the playhead to its moment, and what it names picked on the timeline and frame
              onPress={
                x.gone
                  ? undefined
                  : () => {
                      seek(props.t);
                      if (!('region' in x.target)) pick(x.target);
                    }
              }
              testID={`said-target-${i}${x.gone ? '-gone' : x.rebuilt ? '-rebuilt' : ''}`}
            />
          </View>
        ))}
    </View>
  );
}
