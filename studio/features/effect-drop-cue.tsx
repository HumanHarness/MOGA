// What a carried effect card shows while it is over a place (VeReach, 2026-12-20): the row or lane it would go on is
// lit, in the primary colour when it takes the card and in the destructive one when it cannot, and the chip under the
// hand says what letting go does: 加到 badge, 加到 badge，接在 glow 后面 (a wire of the graph), why it cannot (photo
// 不支持画面效果), or, over nothing, that letting go cancels. The preview outlines what is under the hand as the pointer's
// hover does (preview-effect-drop.ts), and the graph lights the wire it would go into (graph-view.tsx).
import { Image, Text, View, type ImageAsset, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { aim, carriedEffect } from './effect-aim';
import { hovered } from './element-hover';
import { effectDrop, effectFits, type Show } from './palette-effects';
import { isSoundEffect } from './palette-sounds';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { tsxOpen } from './tsx-open';
import { findLayer } from './tsx-pick';

/** What letting the card go now does: on what, whether it takes it, and the words for it. */
export function aimed(): { id: string; ok: boolean; words: string } | null {
  const a = aim();
  const effect = carriedEffect();
  if (!a || !effect) return null;
  // on the preview it is what the frame outlines under the hand
  const id = a.surface === 'preview' ? (hovered()?.layer ?? null) : a.id;
  if (!id) return null;
  const el = findLayer(tsxOpen()?.tree, id);
  const ok = !!el && effectFits(effect, el);
  const words = ok
    ? a.after
      ? tr('effects.drop_into', { name: id, after: a.after })
      : tr('effects.drop_on', { name: id })
    : tr(isSoundEffect(effect) ? 'effects.drop_not_sound' : 'effects.drop_not_picture', { name: id });
  return { id, ok, words };
}

// a fill, as the design's states are shown (docs/design.md): the primary one where it goes, the destructive one where not
const LIT = { ok: 'bg-primary/25', no: 'bg-destructive/20' };

/** A layer's or clip's row in the tab column, with what opens under it, as a place to drop a card on: the row itself
 * (tsx-tree-row.tsx, h-10) is lit while the card is over it. */
export function EffectDropRow(props: { layer: TsxEl; show: Show; children: JSX.Element }) {
  const lit = () => {
    const a = aimed();
    return aim()?.surface === 'row' && a?.id === props.layer.id ? a : null;
  };
  return (
    <View class="relative" {...effectDrop(props.layer, props.show)}>
      {props.children}
      <If when={lit()}>
        {(a) => (
          <View
            class={`absolute top-0 right-0 left-0 h-10 rounded-(--radius-sm) ${a().ok ? LIT.ok : LIT.no}`}
            style={{ pointerEvents: 'none' }}
            testID={`effect-drop-row-${props.layer.id}-${a().ok ? 'ok' : 'no'}`}
          />
        )}
      </If>
    </View>
  );
}

/** The lane the card is over in the timeline, lit across the lanes (inside the lanes' view, under the clips' words). */
export function LaneEffectCue() {
  const lit = () => {
    const a = aim();
    const w = aimed();
    return a?.surface === 'lane' && a.lane && w ? { ...a.lane, ...w } : null;
  };
  return (
    <If when={lit()}>
      {(l) => (
        <View
          class={`absolute right-0 left-0 rounded-(--radius-xs) ${l().ok ? LIT.ok : LIT.no}`}
          style={{ top: l().top, height: l().h, pointerEvents: 'none' }}
          testID={`effect-drop-lane-${l().id}-${l().ok ? 'ok' : 'no'}`}
        />
      )}
    </If>
  );
}

/** What follows the pointer while an effect's card is dragged: its picture and name, and under it what letting go does. */
export function DragChip(props: { title: string; preview?: ImageAsset | string }) {
  const a = () => aimed();
  return (
    <View class="items-start gap-(--space-1)">
      <View class="flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary-container py-(--space-1) pr-(--space-3) pl-(--space-1) shadow-lg">
        {props.preview ? <Image src={props.preview} class="h-6 w-10 rounded-(--radius-full)" /> : null}
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-on-primary-container">{props.title}</Text>
      </View>
      <View
        class={`flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) py-(--space-1) shadow-md ${a() ? (a()!.ok ? 'bg-primary' : 'bg-destructive') : 'bg-inverse-surface'}`}
        testID={`effect-drag-cue-${a() ? (a()!.ok ? 'ok' : 'no') : 'off'}`}
      >
        <Icon
          name={a() ? (a()!.ok ? 'plus' : 'circle-exclamation-point') : 'x'}
          size={14}
          tone={a() ? (a()!.ok ? 'primary-foreground' : 'destructive-foreground') : 'inverse-on-surface'}
        />
        <Text
          class={`text-(length:--type-label-medium) leading-(--type-label-medium-line) ${a() ? (a()!.ok ? 'text-primary-foreground' : 'text-destructive-foreground') : 'text-inverse-on-surface'}`}
        >
          {a()?.words ?? tr('effects.drop_off')}
        </Text>
      </View>
    </View>
  );
}
